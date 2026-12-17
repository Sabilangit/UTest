import zlib from 'node:zlib';
import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import {
  extractScreenId,
  normalizeUrl,
  screenPageUrl,
  updateQualitativeSchema,
  type ViewportBucket,
} from '@utest/shared';
import { db } from '../db/index.js';
import {
  clickEvents,
  missionResults,
  missions,
  pageSnapshots,
  prototypeScreens,
  replayChunks,
  sessions,
} from '../db/schema.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { getOwnedStudy } from '../utils/study-access.js';
import { apiError } from '../utils/api-error.js';
import { getStudyAnalyticsAndTables } from '../services/report-tables.js';

export const analyticsRoutes = new Hono<{ Variables: AuthVariables }>();

analyticsRoutes.use('*', requireAuth);

analyticsRoutes.get('/:studyId/analytics', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const data = await getStudyAnalyticsAndTables(studyId);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  return c.json({
    study: data.study,
    analytics: data.analytics,
  });
});

analyticsRoutes.get('/:studyId/reports/tables', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const data = await getStudyAnalyticsAndTables(studyId);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  return c.json({
    study: data.study,
    ...data.tables,
  });
});

analyticsRoutes.patch('/:studyId/mission-results/:resultId/qualitative', async (c) => {
  const user = c.get('user');
  const { studyId, resultId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateQualitativeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Catatan kualitatif tidak valid.');
  }

  const [existing] = await db
    .select({ id: missionResults.id, sessionId: missionResults.sessionId })
    .from(missionResults)
    .where(eq(missionResults.id, resultId));
  if (!existing) {
    return apiError(c, 404, 'NOT_FOUND', 'Hasil task tidak ditemukan.');
  }

  const [sess] = await db
    .select({ studyId: sessions.studyId })
    .from(sessions)
    .where(eq(sessions.id, existing.sessionId));
  if (!sess || sess.studyId !== studyId) {
    return apiError(c, 403, 'FORBIDDEN', 'Akses ditolak.');
  }

  const [updated] = await db
    .update(missionResults)
    .set(parsed.data)
    .where(eq(missionResults.id, resultId))
    .returning();

  return c.json({ result: updated });
});

analyticsRoutes.get('/:studyId/heatmap', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const pageUrlQuery = c.req.query('pageUrl');
  const viewportBucket = (c.req.query('viewportBucket') || 'desktop') as ViewportBucket;
  const missionId = c.req.query('missionId');

  const nonPreviewSessions = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)));
  const nonPreviewIds = new Set(nonPreviewSessions.map((s) => s.id));

  const allClicks = await db
    .select()
    .from(clickEvents)
    .where(eq(clickEvents.studyId, studyId));

  const validClicks = allClicks.filter((cl) => nonPreviewIds.has(cl.sessionId));
  let pageUrls = Array.from(new Set(validClicks.map((cl) => cl.pageUrl))).sort();

  let screenNames: Record<string, string> | undefined;
  let prototypeScreenImageUrl: string | null = null;
  let prototypeScreenDims: { w: number; h: number } | null = null;

  if (study.targetType === 'prototype') {
    const screens = await db
      .select({
        id: prototypeScreens.id,
        name: prototypeScreens.name,
        width: prototypeScreens.width,
        height: prototypeScreens.height,
        orderIndex: prototypeScreens.orderIndex,
      })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, studyId))
      .orderBy(asc(prototypeScreens.orderIndex));

    screenNames = {};
    const orderedKeys: string[] = [];
    for (const s of screens) {
      const key = screenPageUrl(s.id);
      screenNames[key] = s.name;
      orderedKeys.push(key);
    }
    const extraKeys = pageUrls.filter((u) => !screenNames![u]);
    pageUrls = [...orderedKeys, ...extraKeys];

    const selectedUrl = pageUrlQuery || pageUrls[0] || '/';
    const matchedScreenId = extractScreenId(selectedUrl);
    const matchedScreen = screens.find((s) => s.id === matchedScreenId);
    if (matchedScreen) {
      prototypeScreenImageUrl = `/api/public/prototype/screens/${matchedScreen.id}/image`;
      prototypeScreenDims = { w: matchedScreen.width, h: matchedScreen.height };
    }
  }

  const activeUrl = pageUrlQuery || pageUrls[0] || '/';

  const filtered = validClicks.filter(
    (cl) =>
      cl.pageUrl === activeUrl &&
      cl.viewportBucket === viewportBucket &&
      (!missionId || cl.missionId === missionId),
  );

  const normalized = normalizeUrl(activeUrl);
  const [snapshot] = await db
    .select({
      id: pageSnapshots.id,
      source: pageSnapshots.source,
      mimeType: pageSnapshots.mimeType,
      docW: pageSnapshots.docW,
      docH: pageSnapshots.docH,
    })
    .from(pageSnapshots)
    .where(
      and(
        eq(pageSnapshots.studyId, studyId),
        eq(pageSnapshots.normalizedUrl, normalized),
        eq(pageSnapshots.viewportBucket, viewportBucket),
      ),
    );

  return c.json({
    pageUrls,
    activeUrl,
    viewportBucket,
    clicks: filtered,
    snapshot: snapshot ?? null,
    screenNames,
    prototypeScreenImageUrl: snapshot ? null : prototypeScreenImageUrl,
    prototypeScreenDims: snapshot ? null : prototypeScreenDims,
  });
});

analyticsRoutes.post('/:studyId/snapshots', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  const pageUrl = String(form?.get('pageUrl') || '/');
  const viewportBucket = String(form?.get('viewportBucket') || 'desktop') as ViewportBucket;

  if (!(file instanceof File)) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'File gambar wajib diunggah.');
  }
  if (file.size > 2 * 1024 * 1024) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Ukuran gambar maksimal 2 MB.');
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const normalizedUrl = normalizeUrl(pageUrl);

  const [existing] = await db
    .select({ id: pageSnapshots.id })
    .from(pageSnapshots)
    .where(
      and(
        eq(pageSnapshots.studyId, studyId),
        eq(pageSnapshots.normalizedUrl, normalizedUrl),
        eq(pageSnapshots.viewportBucket, viewportBucket),
      ),
    );

  if (existing) {
    const [updated] = await db
      .update(pageSnapshots)
      .set({
        payloadBytes: buf,
        mimeType: file.type || 'image/png',
        source: 'manual_upload',
        updatedAt: new Date(),
      })
      .where(eq(pageSnapshots.id, existing.id))
      .returning({ id: pageSnapshots.id });
    return c.json({ snapshotId: updated.id });
  }

  const [created] = await db
    .insert(pageSnapshots)
    .values({
      studyId,
      normalizedUrl,
      viewportBucket,
      source: 'manual_upload',
      payloadBytes: buf,
      mimeType: file.type || 'image/png',
      docW: 1280,
      docH: 720,
    })
    .returning({ id: pageSnapshots.id });

  return c.json({ snapshotId: created.id }, 201);
});

analyticsRoutes.get('/:studyId/snapshots/:snapshotId/asset', async (c) => {
  const user = c.get('user');
  const { studyId, snapshotId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const [snap] = await db
    .select()
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.id, snapshotId), eq(pageSnapshots.studyId, studyId)));
  if (!snap) return apiError(c, 404, 'NOT_FOUND', 'Snapshot tidak ditemukan.');

  return c.body(new Uint8Array(snap.payloadBytes), 200, {
    'Content-Type': snap.mimeType,
  });
});

analyticsRoutes.get('/:studyId/sessions', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)))
    .orderBy(asc(sessions.participantSeq));

  return c.json({
    sessions: rows.map((s) => ({
      id: s.id,
      participantCode: `R${s.participantSeq ?? '?'}`,
      participantName: s.participantName || 'Anonim',
      status: s.status,
      viewportBucket: s.viewportBucket,
      susScore: s.susScore,
      startedAt: s.startedAt,
      completedAt: s.completedAt,
      hasReplay: s.replayBytesTotal > 0,
    })),
  });
});

analyticsRoutes.delete('/:studyId/sessions/:sessionId', async (c) => {
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const [deleted] = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.studyId, studyId)))
    .returning({ id: sessions.id });

  if (!deleted) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  return c.json({ ok: true });
});

analyticsRoutes.get('/:studyId/sessions/:sessionId/replay', async (c) => {
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const [sess] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.studyId, studyId)));
  if (!sess) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');

  const chunks = await db
    .select()
    .from(replayChunks)
    .where(eq(replayChunks.sessionId, sessionId))
    .orderBy(asc(replayChunks.chunkIndex));

  const events: unknown[] = [];
  for (const ch of chunks) {
    try {
      const jsonStr = zlib.gunzipSync(ch.payloadGzip).toString('utf-8');
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed)) events.push(...parsed);
    } catch {
      // skip corrupt chunk
    }
  }

  const results = await db
    .select()
    .from(missionResults)
    .where(eq(missionResults.sessionId, sessionId));
  const studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, studyId))
    .orderBy(asc(missions.orderIndex));
  const missionMap = new Map(studyMissions.map((m) => [m.id, m]));

  const clicks = await db
    .select()
    .from(clickEvents)
    .where(eq(clickEvents.sessionId, sessionId))
    .orderBy(asc(clickEvents.timestampMs));

  const markers: {
    type: 'task_start' | 'hint_opened' | 'wrong_click' | 'off_path' | 'rage_click' | 'task_end';
    label: string;
    timestampMs: number;
  }[] = [];

  for (const r of results) {
    const m = missionMap.get(r.missionId);
    const prefix = m ? `Task ${m.orderIndex}` : 'Task';
    markers.push({
      type: 'task_start',
      label: `Mulai ${prefix}`,
      timestampMs: r.startedAt.getTime(),
    });
    if (r.usedHint && r.hintUsedAt) {
      markers.push({
        type: 'hint_opened',
        label: `Petunjuk ${prefix}`,
        timestampMs: r.hintUsedAt.getTime(),
      });
    }
    if (r.endedAt) {
      markers.push({
        type: 'task_end',
        label: `Selesai ${prefix}`,
        timestampMs: r.endedAt.getTime(),
      });
    }
  }

  for (const cl of clicks) {
    if (cl.isWrongClick) {
      markers.push({
        type: 'wrong_click',
        label: 'Salah Klik',
        timestampMs: cl.timestampMs,
      });
    }
    if (cl.isRageClick) {
      markers.push({
        type: 'rage_click',
        label: 'Rage Click',
        timestampMs: cl.timestampMs,
      });
    }
  }

  markers.sort((a, b) => a.timestampMs - b.timestampMs);

  return c.json({
    session: {
      id: sess.id,
      participantCode: `R${sess.participantSeq ?? '?'}`,
      participantName: sess.participantName || 'Anonim',
      status: sess.status,
      viewportBucket: sess.viewportBucket,
      susScore: sess.susScore,
      startedAt: sess.startedAt,
    },
    events,
    missionMarkers: markers,
    missionResults: results.map((r) => ({
      ...r,
      missionTitle: missionMap.get(r.missionId)?.title ?? '',
      orderIndex: missionMap.get(r.missionId)?.orderIndex ?? 0,
    })),
  });
});
