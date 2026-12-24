import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import {
  mergeFigmaDiagnostics,
  normalizeGuardrailConfig,
  prototypeSyncHotspotsEnvelopeSchema,
  prototypeSyncInitSchema,
  prototypeSyncScreenSchema,
  sanitizeFigmaNodeId,
  type FigmaImportDiagnostic,
  type PrototypeScreenMeta,
} from '@utest/shared';
import { env } from '../config/env.js';
import { compressScreenImage } from '../utils/compress-image.js';
import { db, ensurePrototypeSchema, ensureResearchUpgradeSchema } from '../db/index.js';
import {
  missionResults,
  missions,
  prototypeHotspots,
  prototypeScreens,
  replayChunks,
  sessions,
  studies,
} from '../db/schema.js';
import {
  getCachedMissionConfigVersion,
  getCachedPrototypeMeta,
  getCachedScreenImage,
  getCachedStudyMissions,
  getCachedSurveyQuestions,
  invalidatePrototypeMetaCache,
  invalidateStudyCache,
  setCachedScreenImage,
} from '../services/cache.js';
import {
  collectUnresolvedTargetDiagnostics,
  parseHotspotsPerItem,
  relinkPrototypeHotspots,
  savePrototypeHotspots,
  serializeHotspotRow,
  serializeScreenRow,
  verifyPrototypeSyncToken,
} from '../services/prototype-sync.js';
import { needsStudySurvey } from '../services/session-management.js';
import { apiError } from '../utils/api-error.js';

export const publicPrototypeRoutes = new Hono();

// Figma plugin iframe runs with Origin: null; sync routes authenticate via signed syncToken.
// Explicitly allow wildcard origin, Authorization header, and Chromium Private Network Access for localhost dev.
publicPrototypeRoutes.use('/sync/*', async (c, next) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  c.header('Access-Control-Max-Age', '86400');
  if (c.req.header('Access-Control-Request-Private-Network') === 'true') {
    c.header('Access-Control-Allow-Private-Network', 'true');
  }
  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204);
  }
  await next();
});

async function requireSyncClaims(authHeader: string | undefined) {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  return verifyPrototypeSyncToken(token);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

publicPrototypeRoutes.get('/screens/:screenId/image', async (c) => {
  const { screenId } = c.req.param();
  if (!UUID_REGEX.test(screenId)) {
    return apiError(c, 404, 'NOT_FOUND', 'Screen tidak ditemukan.');
  }

  let cached = getCachedScreenImage(screenId);
  if (!cached) {
    const [screen] = await db
      .select({
        studyId: prototypeScreens.studyId,
        imageBytes: prototypeScreens.imageBytes,
        mimeType: prototypeScreens.mimeType,
      })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.id, screenId));

    if (!screen) {
      return apiError(c, 404, 'NOT_FOUND', 'Screen tidak ditemukan.');
    }

    cached = setCachedScreenImage(
      screenId,
      screen.studyId,
      screen.imageBytes,
      screen.mimeType || 'image/png',
    );
  }

  const cacheHeaders = {
    ETag: cached.etag,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'CDN-Cache-Control': 'public, max-age=31536000, immutable',
    'Vercel-CDN-Cache-Control': 'public, max-age=31536000, immutable',
  };

  if (c.req.header('If-None-Match') === cached.etag) {
    return c.body(null, 304, cacheHeaders);
  }

  return c.body(new Uint8Array(cached.buf), 200, {
    'Content-Type': cached.mimeType,
    ...cacheHeaders,
  });
});

publicPrototypeRoutes.get('/config', async (c) => {
  await ensurePrototypeSchema();
  await ensureResearchUpgradeSchema();
  const sessionToken = c.req.query('sessionToken');
  if (!sessionToken) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'sessionToken wajib diisi.');
  }

  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));
  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  const [study, studyMissions, protoMeta, studyQuestions, chunkMaxRows] = await Promise.all([
    db.select().from(studies).where(eq(studies.id, session.studyId)).then((rows) => rows[0]),
    getCachedStudyMissions(session.studyId),
    getCachedPrototypeMeta(session.studyId),
    getCachedSurveyQuestions(session.studyId),
    db
      .select({ maxIdx: sql<number>`COALESCE(MAX(${replayChunks.chunkIndex}), -1)` })
      .from(replayChunks)
      .where(eq(replayChunks.sessionId, session.id)),
  ]);
  if (!study) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  const { screens, hotspots } = protoMeta;
  const appBase = env.APP_URL.replace(/\/$/, '');
  const needsSurvey = study.enableSus || studyQuestions.length > 0;
  const returnPath = needsSurvey
    ? `/t/${study.shortCode}/survey?sessionToken=${encodeURIComponent(session.sessionToken)}${session.isPreview ? '&preview=1' : ''}`
    : `/t/${study.shortCode}/thanks${session.isPreview ? '?preview=1' : ''}`;

  let usedHint = false;
  let hintSource: string = 'none';
  const currentMission = studyMissions[session.currentMissionIndex];
  if (!session.isPreview && currentMission) {
    const [mr] = await db
      .select({ usedHint: missionResults.usedHint, hintSource: missionResults.hintSource })
      .from(missionResults)
      .where(
        and(
          eq(missionResults.sessionId, session.id),
          eq(missionResults.missionId, currentMission.id),
        ),
      );
    if (mr) {
      usedHint = mr.usedHint;
      hintSource = mr.hintSource;
    }
  }

  const chunkMaxRow = chunkMaxRows[0];
  const nextReplayChunkIndex = Number(chunkMaxRow?.maxIdx ?? -1) + 1;

  return c.json({
    isPreview: session.isPreview,
    sessionToken: session.sessionToken,
    status: session.status,
    currentMissionIndex: session.currentMissionIndex,
    nextReplayChunkIndex,
    studyTitle: study.title,
    prototypeConfig: study.prototypeConfig ?? {
      viewportPreset: 'auto',
      figmaFileKey: null,
      figmaFileName: null,
      lastSyncedAt: null,
    },
    enableClickTracking: study.enableClickTracking,
    enableSessionReplay: study.enableSessionReplay,
    enableSus: study.enableSus,
    demoAccount: {
      enabled: study.demoAccountEnabled,
      label: study.demoAccountLabel,
      email: study.demoAccountEmail,
      password: study.demoAccountPassword,
      note: study.demoAccountNote,
    },
    missions: studyMissions.map((m) => ({
      ...m,
      guardrailConfig: normalizeGuardrailConfig(m.guardrailConfig),
      configVersion: getCachedMissionConfigVersion(study.baseUrl, m),
    })),
    screens: screens.map(serializeScreenRow),
    hotspots: hotspots.map(serializeHotspotRow),
    usedHint,
    hintSource,
    returnUrl: `${appBase}${returnPath}`,
  });
});

publicPrototypeRoutes.post('/sync/init', async (c) => {
  await ensurePrototypeSchema();
  const claims = await requireSyncClaims(c.req.header('Authorization'));
  if (!claims) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Token Sync tidak valid atau kedaluwarsa.');
  }

  const body = await c.req.json().catch(() => null);
  const parsed = prototypeSyncInitSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload sync init tidak valid.');
  }

  const [study] = await db.select().from(studies).where(eq(studies.id, claims.studyId));
  if (!study || study.userId !== claims.userId) {
    return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');
  }

  if (parsed.data.syncMode !== 'merge' && parsed.data.replaceExisting) {
    await db.delete(prototypeScreens).where(eq(prototypeScreens.studyId, study.id));
  }

  await db
    .update(studies)
    .set({
      prototypeConfig: {
        viewportPreset: study.prototypeConfig?.viewportPreset ?? 'auto',
        figmaFileKey: parsed.data.figmaFileKey ?? study.prototypeConfig?.figmaFileKey ?? null,
        figmaFileName: parsed.data.figmaFileName ?? study.prototypeConfig?.figmaFileName ?? null,
        lastSyncedAt: study.prototypeConfig?.lastSyncedAt ?? null,
        flowStartFigmaNodeIds:
          parsed.data.flowStartFigmaNodeIds ??
          study.prototypeConfig?.flowStartFigmaNodeIds ??
          [],
        lastImportDiagnostics: study.prototypeConfig?.lastImportDiagnostics ?? [],
        initialVariables:
          parsed.data.initialVariables ??
          study.prototypeConfig?.initialVariables ??
          {},
        variableModes:
          parsed.data.variableModes ??
          study.prototypeConfig?.variableModes ??
          {},
      },
      updatedAt: new Date(),
    })
    .where(eq(studies.id, study.id));
  invalidateStudyCache(study.id, study.shortCode);
  invalidatePrototypeMetaCache(study.id);

  return c.json({ ok: true, studyId: study.id });
});

publicPrototypeRoutes.post('/sync/screen', async (c) => {
  await ensurePrototypeSchema();
  const claims = await requireSyncClaims(c.req.header('Authorization'));
  if (!claims) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Token Sync tidak valid atau kedaluwarsa.');
  }

  const body = await c.req.json().catch(() => null);
  const rawObj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  const sanitizedBody = rawObj
    ? {
        ...rawObj,
        figmaNodeId:
          typeof rawObj.figmaNodeId === 'string'
            ? sanitizeFigmaNodeId(rawObj.figmaNodeId)
            : rawObj.figmaNodeId,
        width:
          typeof rawObj.width === 'number' && Number.isFinite(rawObj.width)
            ? Math.max(1, Math.min(4096, Math.round(rawObj.width)))
            : rawObj.width,
        height:
          typeof rawObj.height === 'number' && Number.isFinite(rawObj.height)
            ? Math.max(1, Math.min(16000, Math.round(rawObj.height)))
            : rawObj.height,
      }
    : body;
  const parsed = prototypeSyncScreenSchema.safeParse(sanitizedBody);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload screen tidak valid.');
  }

  const rawB64 = parsed.data.imageBase64.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(rawB64, 'base64');
  if (buf.length === 0 || buf.length > 3 * 1024 * 1024) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Ukuran gambar screen harus <= 3 MB.');
  }

  // Deduplicate by figmaNodeId even during retries in replace mode
  const [existing] = await db
    .select({
      id: prototypeScreens.id,
      figmaNodeId: prototypeScreens.figmaNodeId,
      orderIndex: prototypeScreens.orderIndex,
    })
    .from(prototypeScreens)
    .where(
      and(
        eq(prototypeScreens.studyId, claims.studyId),
        eq(prototypeScreens.figmaNodeId, parsed.data.figmaNodeId),
      ),
    );
  if (existing) {
    const compressed = await compressScreenImage(buf, parsed.data.mimeType);
    await db
      .update(prototypeScreens)
      .set({
        name: parsed.data.name,
        orderIndex: parsed.data.syncMode === 'merge' ? existing.orderIndex : parsed.data.orderIndex,
        width: parsed.data.width,
        height: parsed.data.height,
        scrollDirection: parsed.data.scrollDirection,
        fixedTopPx: parsed.data.fixedTopPx,
        fixedBottomPx: parsed.data.fixedBottomPx,
        screenKind: parsed.data.screenKind,
        screenMeta: parsed.data.screenMeta as PrototypeScreenMeta,
        imageBytes: compressed.buf,
        mimeType: compressed.mimeType,
        updatedAt: new Date(),
      })
      .where(eq(prototypeScreens.id, existing.id));
    invalidatePrototypeMetaCache(claims.studyId);
    return c.json({ screenId: existing.id, figmaNodeId: existing.figmaNodeId, updated: true });
  }

  let orderIndex = parsed.data.orderIndex;
  if (parsed.data.syncMode === 'merge') {
    const [maxRow] = await db
      .select({ maxOrder: sql<number>`COALESCE(MAX(${prototypeScreens.orderIndex}), 0)::int` })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, claims.studyId));
    orderIndex = Number(maxRow?.maxOrder ?? 0) + 1;
  }

  const compressed = await compressScreenImage(buf, parsed.data.mimeType);
  const [created] = await db
    .insert(prototypeScreens)
    .values({
      studyId: claims.studyId,
      figmaNodeId: parsed.data.figmaNodeId,
      name: parsed.data.name,
      orderIndex,
      width: parsed.data.width,
      height: parsed.data.height,
      scrollDirection: parsed.data.scrollDirection,
      fixedTopPx: parsed.data.fixedTopPx,
      fixedBottomPx: parsed.data.fixedBottomPx,
      screenKind: parsed.data.screenKind,
      screenMeta: parsed.data.screenMeta as PrototypeScreenMeta,
      imageBytes: compressed.buf,
      mimeType: compressed.mimeType,
    })
    .returning({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId });
  invalidatePrototypeMetaCache(claims.studyId);

  return c.json({ screenId: created.id, figmaNodeId: created.figmaNodeId }, 201);
});

publicPrototypeRoutes.post('/sync/hotspots', async (c) => {
  await ensurePrototypeSchema();
  const claims = await requireSyncClaims(c.req.header('Authorization'));
  if (!claims) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Token Sync tidak valid atau kedaluwarsa.');
  }

  const body = await c.req.json().catch(() => null);
  const parsed = prototypeSyncHotspotsEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload hotspot tidak valid.');
  }

  const { valid: validHotspots, diagnostics: itemDiagnostics } = parseHotspotsPerItem(
    parsed.data.hotspots,
  );
  const saved = await savePrototypeHotspots({
    studyId: claims.studyId,
    syncMode: parsed.data.syncMode,
    replaceHotspotScreenNodeIds: parsed.data.replaceHotspotScreenNodeIds,
    hotspots: validHotspots,
  });

  let relinkedCount = 0;
  let finalDiagnostics = mergeFigmaDiagnostics(parsed.data.diagnostics, itemDiagnostics);

  if (parsed.data.finish !== false) {
    relinkedCount = await relinkPrototypeHotspots(claims.studyId);
    const unresolvedDiagnostics = await collectUnresolvedTargetDiagnostics(claims.studyId);
    const extra: FigmaImportDiagnostic[] = [];
    if (relinkedCount > 0) {
      extra.push({
        code: 'relinked_hotspots',
        severity: 'info',
        count: relinkedCount,
        message: `${relinkedCount} hotspot lama otomatis tersambung ulang ke frame yang baru diimpor.`,
      });
    }
    finalDiagnostics = mergeFigmaDiagnostics(finalDiagnostics, unresolvedDiagnostics, extra);

    const now = new Date();
    const [study] = await db
      .select({ prototypeConfig: studies.prototypeConfig })
      .from(studies)
      .where(eq(studies.id, claims.studyId));

    await db
      .update(studies)
      .set({
        verifiedAt: now,
        updatedAt: now,
        prototypeConfig: {
          viewportPreset: study?.prototypeConfig?.viewportPreset ?? 'auto',
          figmaFileKey: study?.prototypeConfig?.figmaFileKey ?? null,
          figmaFileName: study?.prototypeConfig?.figmaFileName ?? null,
          lastSyncedAt: now.toISOString(),
          flowStartFigmaNodeIds:
            parsed.data.flowStartFigmaNodeIds ??
            study?.prototypeConfig?.flowStartFigmaNodeIds ??
            [],
          lastImportDiagnostics: finalDiagnostics.slice(0, 30),
          initialVariables:
            parsed.data.initialVariables ??
            study?.prototypeConfig?.initialVariables ??
            {},
          variableModes:
            parsed.data.variableModes ??
            study?.prototypeConfig?.variableModes ??
            {},
        },
      })
      .where(eq(studies.id, claims.studyId));
    invalidateStudyCache(claims.studyId);
  }
  invalidatePrototypeMetaCache(claims.studyId);

  return c.json({
    ok: true,
    hotspotCount: saved.hotspotCount,
    relinkedCount,
    diagnostics: finalDiagnostics,
  });
});
