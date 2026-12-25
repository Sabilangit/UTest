import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Hono, type Context } from 'hono';
import { and, eq } from 'drizzle-orm';
import { SignJWT, jwtVerify } from 'jose';
import { getCookie, setCookie } from 'hono/cookie';
import {
  persistedReportMetaSchema,
  updateReportShareSchema,
  verifyReportSharePinSchema,
  type ReportShareConfig,
} from '@utest/shared';
import { env, isCookieSecure } from '../config/env.js';
import { db, ensureReportUpgradeSchema } from '../db/index.js';
import { pageSnapshots, studies } from '../db/schema.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { invalidateStudyCache } from '../services/cache.js';
import { getStudyPathAnalysis } from '../services/path-analysis.js';
import {
  getStudyAnalyticsAndTables,
  hasActiveSegmentationFilters,
  parseSegmentationFilters,
} from '../services/report-tables.js';
import { getStudyReportVisuals } from '../services/report-visuals.js';
import { apiError } from '../utils/api-error.js';
import { getOwnedStudy } from '../utils/study-access.js';

const SECRET_KEY = new TextEncoder().encode(env.JWT_SECRET);
const REPORT_PIN_COOKIE = 'utest_rpin';

function generateShareToken(): string {
  return crypto.randomBytes(16).toString('base64url');
}

async function signReportPinToken(shareToken: string): Promise<string> {
  return new SignJWT({ shareToken })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(SECRET_KEY);
}

async function hasValidReportPinCookie(c: Context, shareToken: string): Promise<boolean> {
  const cookie = getCookie(c, REPORT_PIN_COOKIE);
  if (!cookie) return false;
  try {
    const { payload } = await jwtVerify(cookie, SECRET_KEY);
    return payload.shareToken === shareToken;
  } catch {
    return false;
  }
}

// =========================================================================
// Authenticated routes (mounted at /api/studies)
// =========================================================================

export const reportSettingsRoutes = new Hono<{ Variables: AuthVariables }>();
reportSettingsRoutes.use('*', requireAuth);

reportSettingsRoutes.get('/:studyId/report-settings', async (c) => {
  await ensureReportUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const shareConfig: ReportShareConfig = study.reportShareConfig ?? {
    anonymizeParticipants: true,
    defaultFormat: 'executive',
    expiresAt: null,
    viewCount: 0,
    lastViewedAt: null,
    allowInteractiveExplore: true,
  };

  return c.json({
    reportMeta: study.reportMeta ?? null,
    share: {
      enabled: study.reportShareEnabled,
      shareToken: study.reportShareToken ?? null,
      hasPin: Boolean(study.reportSharePinHash),
      anonymizeParticipants: shareConfig.anonymizeParticipants !== false,
      defaultFormat: shareConfig.defaultFormat ?? 'executive',
      expiresAt: shareConfig.expiresAt ?? null,
      viewCount: shareConfig.viewCount ?? 0,
      lastViewedAt: shareConfig.lastViewedAt ?? null,
      allowInteractiveExplore: shareConfig.allowInteractiveExplore !== false,
      shareUrl:
        study.reportShareEnabled && study.reportShareToken
          ? `${env.APP_URL}/r/${study.reportShareToken}`
          : null,
    },
  });
});

reportSettingsRoutes.put('/:studyId/report-settings', async (c) => {
  await ensureReportUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = persistedReportMetaSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Pengaturan sampul & bab laporan tidak valid.');
  }

  await db
    .update(studies)
    .set({ reportMeta: parsed.data, updatedAt: new Date() })
    .where(eq(studies.id, study.id));
  invalidateStudyCache(study.id, study.shortCode);

  return c.json({ ok: true, reportMeta: parsed.data });
});

reportSettingsRoutes.put('/:studyId/report-share', async (c) => {
  await ensureReportUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateReportShareSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Konfigurasi tautan berbagi laporan tidak valid.');
  }

  const nextToken =
    parsed.data.regenerateToken || !study.reportShareToken
      ? generateShareToken()
      : study.reportShareToken;

  let nextPinHash = study.reportSharePinHash ?? null;
  if (parsed.data.clearPin) {
    nextPinHash = null;
  } else if (typeof parsed.data.pin === 'string' && parsed.data.pin.length >= 4) {
    nextPinHash = await bcrypt.hash(parsed.data.pin, 10);
  }

  const prevShareConfig = study.reportShareConfig ?? {
    anonymizeParticipants: true,
    defaultFormat: 'executive' as const,
  };

  const nextShareConfig: ReportShareConfig = {
    anonymizeParticipants: parsed.data.anonymizeParticipants !== false,
    defaultFormat: parsed.data.defaultFormat ?? 'executive',
    expiresAt:
      parsed.data.expiresAt === undefined
        ? (prevShareConfig.expiresAt ?? null)
        : parsed.data.expiresAt,
    allowInteractiveExplore: parsed.data.allowInteractiveExplore !== false,
    viewCount: parsed.data.regenerateToken ? 0 : (prevShareConfig.viewCount ?? 0),
    lastViewedAt: parsed.data.regenerateToken ? null : (prevShareConfig.lastViewedAt ?? null),
  };

  await db
    .update(studies)
    .set({
      reportShareEnabled: parsed.data.enabled,
      reportShareToken: nextToken,
      reportSharePinHash: nextPinHash,
      reportShareConfig: nextShareConfig,
      updatedAt: new Date(),
    })
    .where(eq(studies.id, study.id));
  invalidateStudyCache(study.id, study.shortCode);

  return c.json({
    share: {
      enabled: parsed.data.enabled,
      shareToken: nextToken,
      hasPin: Boolean(nextPinHash),
      anonymizeParticipants: nextShareConfig.anonymizeParticipants,
      defaultFormat: nextShareConfig.defaultFormat,
      expiresAt: nextShareConfig.expiresAt ?? null,
      viewCount: nextShareConfig.viewCount ?? 0,
      lastViewedAt: nextShareConfig.lastViewedAt ?? null,
      allowInteractiveExplore: nextShareConfig.allowInteractiveExplore !== false,
      shareUrl: parsed.data.enabled ? `${env.APP_URL}/r/${nextToken}` : null,
    },
  });
});

reportSettingsRoutes.get('/:studyId/reports/visuals', async (c) => {
  await ensureReportUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const visuals = await getStudyReportVisuals(study);
  return c.json({ visuals });
});

// =========================================================================
// Public Read-Only Shared Report Routes (mounted at /api/public/reports)
// =========================================================================

export const publicReportRoutes = new Hono();

publicReportRoutes.get('/:shareToken', async (c) => {
  await ensureReportUpgradeSchema();
  const { shareToken } = c.req.param();
  if (!shareToken || shareToken.length < 8) {
    return apiError(c, 404, 'NOT_FOUND', 'Tautan laporan tidak ditemukan.');
  }

  const [study] = await db
    .select()
    .from(studies)
    .where(and(eq(studies.reportShareToken, shareToken), eq(studies.reportShareEnabled, true)));

  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Laporan publik tidak ditemukan atau sudah dinonaktifkan.');
  }

  const shareConfig: ReportShareConfig = study.reportShareConfig ?? {
    anonymizeParticipants: true,
    defaultFormat: 'executive',
    expiresAt: null,
    viewCount: 0,
    lastViewedAt: null,
    allowInteractiveExplore: true,
  };

  if (shareConfig.expiresAt) {
    const expMs = Date.parse(shareConfig.expiresAt);
    if (Number.isFinite(expMs) && Date.now() > expMs) {
      return c.json({
        locked: false,
        expired: true,
        studyTitle: study.title,
        expiresAt: shareConfig.expiresAt,
      });
    }
  }

  if (study.reportSharePinHash) {
    const unlocked = await hasValidReportPinCookie(c, shareToken);
    if (!unlocked) {
      return c.json({
        locked: true,
        studyTitle: study.title,
        targetType: study.targetType,
      });
    }
  }

  const filters = parseSegmentationFilters(c);
  const allowInteractive = shareConfig.allowInteractiveExplore !== false;
  const effectiveFilters = allowInteractive ? filters : undefined;

  const [bundle, visuals, pathData] = await Promise.all([
    getStudyAnalyticsAndTables(study.id, effectiveFilters, study),
    getStudyReportVisuals(study, { shareToken }),
    allowInteractive ? getStudyPathAnalysis(study, effectiveFilters) : Promise.resolve({ tasks: [] }),
  ]);

  if (!bundle) {
    return apiError(c, 404, 'NOT_FOUND', 'Data laporan tidak tersedia.');
  }

  // Increment view counter only on unfiltered initial loads (non-blocking)
  if (!hasActiveSegmentationFilters(filters)) {
    const nextConfig: ReportShareConfig = {
      ...shareConfig,
      viewCount: (shareConfig.viewCount ?? 0) + 1,
      lastViewedAt: new Date().toISOString(),
    };
    void db
      .update(studies)
      .set({ reportShareConfig: nextConfig })
      .where(eq(studies.id, study.id))
      .catch(() => {});
  }

  const anonymize = shareConfig.anonymizeParticipants !== false;

  const safeProfiles = bundle.tables.profiles.map((p) => ({
    ...p,
    participantName: anonymize ? `Responden ${p.participantCode}` : p.participantName,
  }));

  return c.json({
    locked: false,
    expired: false,
    defaultFormat: shareConfig.defaultFormat ?? 'executive',
    anonymized: anonymize,
    allowInteractiveExplore: allowInteractive,
    expiresAt: shareConfig.expiresAt ?? null,
    reportMeta: study.reportMeta ?? null,
    study: bundle.study,
    analytics: bundle.analytics,
    report: {
      study: bundle.study,
      ...bundle.tables,
      profiles: safeProfiles,
    },
    visuals,
    paths: pathData.tasks,
  });
});

publicReportRoutes.post('/:shareToken/verify-pin', async (c) => {
  await ensureReportUpgradeSchema();
  const { shareToken } = c.req.param();
  const body = await c.req.json().catch(() => null);
  const parsed = verifyReportSharePinSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Masukkan PIN akses yang valid.');
  }

  const [study] = await db
    .select({
      id: studies.id,
      reportSharePinHash: studies.reportSharePinHash,
      reportShareEnabled: studies.reportShareEnabled,
    })
    .from(studies)
    .where(and(eq(studies.reportShareToken, shareToken), eq(studies.reportShareEnabled, true)));

  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Laporan publik tidak ditemukan.');
  }

  if (!study.reportSharePinHash) {
    return c.json({ ok: true });
  }

  const ok = await bcrypt.compare(parsed.data.pin, study.reportSharePinHash);
  if (!ok) {
    return apiError(c, 401, 'UNAUTHORIZED', 'PIN akses tidak sesuai.');
  }

  const jwt = await signReportPinToken(shareToken);
  setCookie(c, REPORT_PIN_COOKIE, jwt, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/api/public/reports',
    maxAge: 60 * 60 * 12,
    secure: isCookieSecure,
  });

  return c.json({ ok: true });
});

publicReportRoutes.get('/:shareToken/snapshot/:snapshotId', async (c) => {
  await ensureReportUpgradeSchema();
  const { shareToken, snapshotId } = c.req.param();
  const [study] = await db
    .select({
      id: studies.id,
      reportSharePinHash: studies.reportSharePinHash,
    })
    .from(studies)
    .where(and(eq(studies.reportShareToken, shareToken), eq(studies.reportShareEnabled, true)));

  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Laporan publik tidak ditemukan.');
  }
  if (study.reportSharePinHash && !(await hasValidReportPinCookie(c, shareToken))) {
    return apiError(c, 401, 'UNAUTHORIZED', 'PIN diperlukan.');
  }

  const [snap] = await db
    .select({
      payloadBytes: pageSnapshots.payloadBytes,
      mimeType: pageSnapshots.mimeType,
    })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.id, snapshotId), eq(pageSnapshots.studyId, study.id)));

  if (!snap || !snap.mimeType.toLowerCase().startsWith('image/')) {
    return apiError(c, 404, 'NOT_FOUND', 'Gambar snapshot tidak ditemukan.');
  }

  return c.body(new Uint8Array(snap.payloadBytes), 200, {
    'Content-Type': snap.mimeType,
    'Cache-Control': 'private, max-age=300',
  });
});
