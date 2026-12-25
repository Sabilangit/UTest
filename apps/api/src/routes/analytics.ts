import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Hono } from 'hono';
import { and, asc, desc, eq, gt, inArray, lt, or } from 'drizzle-orm';
import {
  buildAutoIssueFlags,
  bulkDeleteSessionsSchema,
  bulkExcludeSessionsSchema,
  calculateSusBreakdown,
  computeNumericMedian,
  createReplayNoteSchema,
  createStudyIssueSchema,
  detectDuplicateRespondents,
  evaluateSessionQuality,
  excludeSessionSchema,
  extractScreenId,
  getSusInterpretation,
  normalizeUrl,
  screenPageUrl,
  updateQualitativeSchema,
  updateReplayNoteSchema,
  updateStudyIssueSchema,
  type HintSource,
  type MissionResultStatus,
  type ViewportBucket,
} from '@utest/shared';
import { z } from 'zod';
import { db, ensureResearchUpgradeSchema } from '../db/index.js';
import {
  clickEvents,
  missionResults,
  missions,
  pageSnapshots,
  prototypeHotspots,
  prototypeScreens,
  replayChunks,
  replayNotes,
  sessions,
  studyIssues,
  studyRetests,
  surveyAnswers,
  surveyQuestions,
} from '../db/schema.js';
import { getCheckpointReport } from '../services/checkpoint-report.js';
import { env } from '../config/env.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { getOwnedStudy } from '../utils/study-access.js';
import { apiError } from '../utils/api-error.js';
import {
  getSessionReplayNotes,
  getStudyIssuesWithEvidence,
} from '../services/issue-synthesis.js';
import {
  getStudyAnalyticsAndTables,
  hasActiveSegmentationFilters,
  matchesAnalyticsSegment,
  parseSegmentationFilters,
} from '../services/report-tables.js';
import { getStudyPathAnalysis } from '../services/path-analysis.js';
import {
  bulkDeleteSessionsAndRenumber,
  deleteSingleSessionAndRenumber,
} from '../services/session-management.js';
import {
  getCachedReplayEvents,
  invalidateStudyAnalyticsCache,
  setCachedReplayEvents,
} from '../services/cache.js';

const gunzipAsync = promisify(zlib.gunzip);

export const analyticsRoutes = new Hono<{ Variables: AuthVariables }>();

analyticsRoutes.use('*', requireAuth);

analyticsRoutes.get('/:studyId/missions/:missionId/checkpoints', async c => {
  const { studyId, missionId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, c.get('user').sub);
  if (error || !study) return error;
  const [mission] = await db.select().from(missions)
    .where(and(eq(missions.id, missionId), eq(missions.studyId, study.id)));
  if (!mission || study.targetType !== 'web') return apiError(c, 404, 'NOT_FOUND', 'Tugas web tidak ditemukan.');
  const checkpointId = c.req.query('checkpointId');
  const page = Number(c.req.query('page') ?? 0);
  if (!Number.isSafeInteger(page) || page < 0 || page > 100_000) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Halaman tidak valid.');
  }
  return c.json(await getCheckpointReport(
    study.id, study.baseUrl, mission, parseSegmentationFilters(c), checkpointId ? { checkpointId, page } : null,
  ));
});

analyticsRoutes.get('/:studyId/analytics-bundle', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const data = await getStudyAnalyticsAndTables(studyId, parseSegmentationFilters(c), study);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  return c.json({
    study: data.study,
    analytics: data.analytics,
    tables: data.tables,
  });
});

analyticsRoutes.get('/:studyId/analytics', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const data = await getStudyAnalyticsAndTables(studyId, parseSegmentationFilters(c), study);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  return c.json({
    study: data.study,
    analytics: data.analytics,
  });
});

analyticsRoutes.get('/:studyId/reports/tables', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const data = await getStudyAnalyticsAndTables(studyId, parseSegmentationFilters(c), study);
  if (!data) return apiError(c, 404, 'NOT_FOUND', 'Studi tidak ditemukan.');

  return c.json({
    study: data.study,
    ...data.tables,
  });
});

analyticsRoutes.get('/:studyId/paths', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const missionId = c.req.query('missionId') || undefined;
  const result = await getStudyPathAnalysis(study, parseSegmentationFilters(c), missionId);
  return c.json(result);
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

  invalidateStudyAnalyticsCache(studyId);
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
  const rawOutcome = c.req.query('outcome');
  const outcome: 'success' | 'failed' | undefined =
    rawOutcome === 'success' || rawOutcome === 'failed' ? rawOutcome : undefined;

  const [distinctUrlRows, screens] = await Promise.all([
    db
      .selectDistinct({ pageUrl: clickEvents.pageUrl })
      .from(clickEvents)
      .innerJoin(sessions, eq(sessions.id, clickEvents.sessionId))
      .where(
        and(
          eq(clickEvents.studyId, studyId),
          eq(sessions.isPreview, false),
          eq(sessions.excludedFromStats, false),
        ),
      )
      .orderBy(asc(clickEvents.pageUrl)),
    study.targetType === 'prototype'
      ? db
          .select({
            id: prototypeScreens.id,
            name: prototypeScreens.name,
            width: prototypeScreens.width,
            height: prototypeScreens.height,
            orderIndex: prototypeScreens.orderIndex,
            screenKind: prototypeScreens.screenKind,
            updatedAt: prototypeScreens.updatedAt,
          })
          .from(prototypeScreens)
          .where(eq(prototypeScreens.studyId, studyId))
          .orderBy(asc(prototypeScreens.orderIndex))
      : Promise.resolve([]),
  ]);

  let pageUrls = distinctUrlRows.map((r) => r.pageUrl);

  let screenNames: Record<string, string> | undefined;
  let prototypeScreenImageUrl: string | null = null;
  let prototypeScreenDims: { w: number; h: number } | null = null;
  let matchedScreenIdForHotspots: string | null = null;

  if (study.targetType === 'prototype') {
    screenNames = {};
    const orderedKeys: string[] = [];
    for (const s of screens) {
      if (s.screenKind && s.screenKind !== 'screen') continue;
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
      prototypeScreenImageUrl = `/api/public/prototype/screens/${matchedScreen.id}/image?v=${matchedScreen.updatedAt.getTime()}`;
      prototypeScreenDims = { w: matchedScreen.width, h: matchedScreen.height };
      matchedScreenIdForHotspots = matchedScreen.id;
    }
  }

  const activeUrl = pageUrlQuery || pageUrls[0] || '/';
  const normalized = normalizeUrl(activeUrl);

  // Support global segmentation filters (profile, inviteSource, sessionStatus, dateFrom/dateTo) on Heatmap
  const segFilters = parseSegmentationFilters(c);
  const nonViewportSegFilters = { ...segFilters, viewport: undefined };
  let segSessionIds: string[] | null = null;
  let segEmpty = false;
  if (hasActiveSegmentationFilters(nonViewportSegFilters)) {
    const candidateSessions = await db
      .select({
        id: sessions.id,
        viewportBucket: sessions.viewportBucket,
        participantProfile: sessions.participantProfile,
        inviteSource: sessions.inviteSource,
        status: sessions.status,
        startedAt: sessions.startedAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.studyId, studyId),
          eq(sessions.isPreview, false),
          eq(sessions.excludedFromStats, false),
        ),
      );
    segSessionIds = candidateSessions
      .filter((s) => matchesAnalyticsSegment(s, nonViewportSegFilters))
      .map((s) => s.id);
    if (segSessionIds.length === 0) segEmpty = true;
  }

  const clickFilters = [
    eq(clickEvents.studyId, studyId),
    eq(clickEvents.pageUrl, activeUrl),
    eq(clickEvents.viewportBucket, viewportBucket),
    eq(sessions.isPreview, false),
    eq(sessions.excludedFromStats, false),
  ];
  if (missionId) {
    clickFilters.push(eq(clickEvents.missionId, missionId));
  }
  if (segSessionIds && segSessionIds.length > 0) {
    clickFilters.push(inArray(clickEvents.sessionId, segSessionIds));
  }

  let outcomeEmpty = segEmpty;
  if (!outcomeEmpty && outcome) {
    if (missionId) {
      const outcomeSessions = await db
        .selectDistinct({ sessionId: missionResults.sessionId })
        .from(missionResults)
        .innerJoin(sessions, eq(sessions.id, missionResults.sessionId))
        .where(
          and(
            eq(missionResults.missionId, missionId),
            eq(sessions.studyId, studyId),
            eq(sessions.isPreview, false),
            eq(sessions.excludedFromStats, false),
            outcome === 'success'
              ? eq(missionResults.status, 'success')
              : inArray(missionResults.status, ['give_up', 'drop_off']),
          ),
        );
      if (outcomeSessions.length === 0) {
        outcomeEmpty = true;
      } else {
        clickFilters.push(
          inArray(
            clickEvents.sessionId,
            outcomeSessions.map((r) => r.sessionId),
          ),
        );
      }
    } else {
      clickFilters.push(
        eq(sessions.status, outcome === 'success' ? 'completed' : 'abandoned'),
      );
    }
  }

  const [filteredRaw, snapshotRows, screenHotspots] = await Promise.all([
    outcomeEmpty
      ? Promise.resolve([])
      : db
          .select({
            id: clickEvents.id,
            studyId: clickEvents.studyId,
            sessionId: clickEvents.sessionId,
            participantSeq: sessions.participantSeq,
            missionId: clickEvents.missionId,
            pageUrl: clickEvents.pageUrl,
            viewportBucket: clickEvents.viewportBucket,
            xPct: clickEvents.xPct,
            yPct: clickEvents.yPct,
            pageX: clickEvents.pageX,
            pageY: clickEvents.pageY,
            docW: clickEvents.docW,
            docH: clickEvents.docH,
            isWrongClick: clickEvents.isWrongClick,
            isRageClick: clickEvents.isRageClick,
            isDeadClick: clickEvents.isDeadClick,
            cssSelector: clickEvents.cssSelector,
            elementTag: clickEvents.elementTag,
            elementText: clickEvents.elementText,
            timestampMs: clickEvents.timestampMs,
          })
          .from(clickEvents)
          .innerJoin(sessions, eq(sessions.id, clickEvents.sessionId))
          .where(and(...clickFilters))
          .orderBy(asc(clickEvents.timestampMs)),
    db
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
      ),
    matchedScreenIdForHotspots
      ? db
          .select({
            id: prototypeHotspots.id,
            label: prototypeHotspots.label,
            xPct: prototypeHotspots.xPct,
            yPct: prototypeHotspots.yPct,
            wPct: prototypeHotspots.wPct,
            hPct: prototypeHotspots.hPct,
            actionType: prototypeHotspots.actionType,
            targetScreenId: prototypeHotspots.targetScreenId,
          })
          .from(prototypeHotspots)
          .where(
            and(
              eq(prototypeHotspots.studyId, studyId),
              eq(prototypeHotspots.screenId, matchedScreenIdForHotspots),
            ),
          )
      : Promise.resolve([]),
  ]);

  const filtered = filteredRaw.map(({ participantSeq, ...rest }) => ({
    ...rest,
    participantCode: `R${participantSeq ?? '?'}`,
  }));

  const snapshot = snapshotRows[0];

  return c.json({
    pageUrls,
    activeUrl,
    viewportBucket,
    clicks: filtered,
    snapshot: snapshot ?? null,
    screenNames,
    prototypeScreenImageUrl: snapshot ? null : prototypeScreenImageUrl,
    prototypeScreenDims: snapshot ? null : prototypeScreenDims,
    prototypeHotspots: screenHotspots,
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
  const parsedDocW = Number(form?.get('docW'));
  const parsedDocH = Number(form?.get('docH'));
  const docW = Number.isFinite(parsedDocW) && parsedDocW >= 100 && parsedDocW <= 20000 ? Math.round(parsedDocW) : 1280;
  const docH = Number.isFinite(parsedDocH) && parsedDocH >= 100 && parsedDocH <= 20000 ? Math.round(parsedDocH) : 720;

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
        docW,
        docH,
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
      docW,
      docH,
    })
    .returning({ id: pageSnapshots.id });

  return c.json({ snapshotId: created.id }, 201);
});

analyticsRoutes.get('/:studyId/snapshots/:snapshotId/asset', async (c) => {
  const user = c.get('user');
  const { studyId, snapshotId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const [meta] = await db
    .select({
      id: pageSnapshots.id,
      mimeType: pageSnapshots.mimeType,
      updatedAt: pageSnapshots.updatedAt,
    })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.id, snapshotId), eq(pageSnapshots.studyId, studyId)));
  if (!meta) return apiError(c, 404, 'NOT_FOUND', 'Snapshot tidak ditemukan.');

  const etag = `"${meta.id}-${meta.updatedAt.getTime()}"`;
  if (c.req.header('If-None-Match') === etag) {
    return c.body(null, 304, {
      ETag: etag,
      'Cache-Control': 'private, no-cache',
    });
  }

  const [snap] = await db
    .select({ payloadBytes: pageSnapshots.payloadBytes, mimeType: pageSnapshots.mimeType })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.id, snapshotId), eq(pageSnapshots.studyId, studyId)));
  if (!snap) return apiError(c, 404, 'NOT_FOUND', 'Snapshot tidak ditemukan.');

  return c.body(new Uint8Array(snap.payloadBytes), 200, {
    'Content-Type': snap.mimeType,
    ETag: etag,
    'Cache-Control': 'private, no-cache',
  });
});

analyticsRoutes.get('/:studyId/sessions', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const allRows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)))
    .orderBy(asc(sessions.participantSeq));

  const segFilters = parseSegmentationFilters(c);
  const rows = hasActiveSegmentationFilters(segFilters)
    ? allRows.filter((s) => matchesAnalyticsSegment(s, segFilters))
    : allRows;

  const sessionIds = rows.map((s) => s.id);
  const allResults =
    sessionIds.length > 0
      ? await db
          .select()
          .from(missionResults)
          .where(inArray(missionResults.sessionId, sessionIds))
      : [];

  const issueBySession = new Map<
    string,
    { issueCount: number; failedTaskCount: number; durationsSec: number[]; statuses: string[] }
  >();
  for (const r of allResults) {
    const cur = issueBySession.get(r.sessionId) ?? {
      issueCount: 0,
      failedTaskCount: 0,
      durationsSec: [],
      statuses: [],
    };
    const flags = buildAutoIssueFlags({
      status: r.status as MissionResultStatus,
      usedHint: r.usedHint,
      hintSource: r.hintSource as HintSource,
      wrongClickCount: r.wrongClickCount,
      offPathCount: r.offPathCount,
      rageClickCount: r.rageClickCount,
      deadClickCount: r.deadClickCount,
      seqScore: r.seqScore,
    });
    if (flags.length > 0 || r.usabilityIssue.trim() !== '') {
      cur.issueCount += 1;
    }
    if (r.status === 'give_up' || r.status === 'drop_off') {
      cur.failedTaskCount += 1;
    }
    if (r.durationMs !== null && r.durationMs > 0) {
      cur.durationsSec.push(Math.round((r.durationMs / 1000) * 100) / 100);
    }
    cur.statuses.push(r.status);
    issueBySession.set(r.sessionId, cur);
  }

  const perSessionAvgDurations: number[] = [];
  for (const s of rows) {
    const info = issueBySession.get(s.id);
    if (info && info.durationsSec.length > 0) {
      perSessionAvgDurations.push(
        info.durationsSec.reduce((a, b) => a + b, 0) / info.durationsSec.length,
      );
    }
  }
  const studyMedianTaskDurationSec = computeNumericMedian(perSessionAvgDurations);
  const duplicatesBySessionId = detectDuplicateRespondents(
    rows.map((s) => ({
      id: s.id,
      participantCode: `R${s.participantSeq ?? '?'}`,
      participantName: s.participantName || '',
      participantProfile: s.participantProfile,
      userAgent: s.userAgent,
      startedAtMs: s.startedAt.getTime(),
    })),
  );

  return c.json({
    sessions: rows.map((s) => {
      const counts = issueBySession.get(s.id) ?? {
        issueCount: 0,
        failedTaskCount: 0,
        durationsSec: [],
        statuses: [],
      };
      const quality = evaluateSessionQuality({
        susAnswers: s.susAnswers,
        taskDurationsSec: counts.durationsSec,
        taskStatuses: counts.statuses,
        studyMedianTaskDurationSec,
        studySessionCount: rows.length,
        duplicateOfCodes: duplicatesBySessionId.get(s.id),
      });
      const totalDurationSec =
        counts.durationsSec.length > 0
          ? Math.round(counts.durationsSec.reduce((a, b) => a + b, 0) * 10) / 10
          : s.completedAt
            ? Math.max(0, Math.round((s.completedAt.getTime() - s.startedAt.getTime()) / 100) / 10)
            : null;
      return {
        id: s.id,
        participantCode: `R${s.participantSeq ?? '?'}`,
        participantName: s.participantName || 'Anonim',
        participantProfile: s.participantProfile ?? {},
        inviteSource: s.inviteSource ?? 'unknown',
        status: s.status,
        viewportBucket: s.viewportBucket,
        susScore: s.susScore,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        hasReplay: s.replayBytesTotal > 0,
        replayBytesTotal: s.replayBytesTotal,
        maxReplayBytes: env.MAX_REPLAY_BYTES_PER_SESSION,
        excludedFromStats: s.excludedFromStats,
        qualityFlags: quality.flags,
        avgTaskDurationSec: quality.avgTaskDurationSec,
        totalDurationSec,
        issueCount: counts.issueCount,
        failedTaskCount: counts.failedTaskCount,
      };
    }),
  });
});

analyticsRoutes.post('/:studyId/sessions/bulk-exclude', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = bulkExcludeSessionsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload pengecualian massal tidak valid.');
  }

  const updated = await db
    .update(sessions)
    .set({ excludedFromStats: parsed.data.excluded })
    .where(
      and(
        eq(sessions.studyId, studyId),
        eq(sessions.isPreview, false),
        inArray(sessions.id, parsed.data.sessionIds),
      ),
    )
    .returning({ id: sessions.id });

  invalidateStudyAnalyticsCache(studyId);
  return c.json({ ok: true, updatedCount: updated.length });
});

analyticsRoutes.get('/:studyId/sessions/:sessionId/summary', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const [sess] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.studyId, studyId)));
  if (!sess) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');

  const [studyMissions, results, studyQuestions, answers, firstChunk, issueList] = await Promise.all([
    db
      .select({ id: missions.id, orderIndex: missions.orderIndex, title: missions.title })
      .from(missions)
      .where(eq(missions.studyId, studyId))
      .orderBy(asc(missions.orderIndex)),
    db
      .select()
      .from(missionResults)
      .where(eq(missionResults.sessionId, sessionId)),
    db
      .select()
      .from(surveyQuestions)
      .where(eq(surveyQuestions.studyId, studyId))
      .orderBy(asc(surveyQuestions.orderIndex)),
    db
      .select()
      .from(surveyAnswers)
      .where(eq(surveyAnswers.sessionId, sessionId)),
    db
      .select({ firstTimestampMs: replayChunks.firstTimestampMs })
      .from(replayChunks)
      .where(eq(replayChunks.sessionId, sessionId))
      .orderBy(asc(replayChunks.chunkIndex))
      .limit(1),
    db
      .select({ id: studyIssues.id, title: studyIssues.title, severity: studyIssues.severity })
      .from(studyIssues)
      .where(eq(studyIssues.studyId, studyId)),
  ]);

  const participantCode = `R${sess.participantSeq ?? '?'}`;
  const firstTs = firstChunk[0]?.firstTimestampMs ?? 0;
  const notes = await getSessionReplayNotes(studyId, sessionId, participantCode, firstTs, {
    missions: studyMissions,
    issues: issueList,
  });

  const missionMap = new Map(studyMissions.map((m) => [m.id, m]));
  const enrichedResults = results
    .map((r) => {
      const m = missionMap.get(r.missionId);
      return {
        id: r.id,
        missionId: r.missionId,
        orderIndex: m?.orderIndex ?? 0,
        missionTitle: m?.title ?? '',
        status: r.status,
        durationSec: r.durationMs !== null ? Math.round((r.durationMs / 1000) * 100) / 100 : null,
        clickCount: r.clickCount,
        wrongClickCount: r.wrongClickCount,
        offPathCount: r.offPathCount,
        rageClickCount: r.rageClickCount,
        deadClickCount: r.deadClickCount,
        usedHint: r.usedHint,
        hintSource: r.hintSource,
        seqScore: r.seqScore,
        feedbackText: r.feedbackText ?? '',
        feedbackTags: r.feedbackTags ?? [],
        usabilityIssue: r.usabilityIssue,
        researcherNote: r.researcherNote,
        autoFlags: buildAutoIssueFlags({
          status: r.status as MissionResultStatus,
          usedHint: r.usedHint,
          hintSource: r.hintSource as HintSource,
          wrongClickCount: r.wrongClickCount,
          offPathCount: r.offPathCount,
          rageClickCount: r.rageClickCount,
          deadClickCount: r.deadClickCount,
          seqScore: r.seqScore,
        }),
      };
    })
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const answerMap = new Map(answers.map((a) => [a.questionId, a.answerValue]));
  const customSurveyAnswers = studyQuestions.map((q) => ({
    questionId: q.id,
    orderIndex: q.orderIndex,
    questionType: q.questionType,
    prompt: q.prompt,
    answerValue: answerMap.get(q.id) ?? '',
  }));

  const susBreakdown =
    Array.isArray(sess.susAnswers) && sess.susAnswers.length === 10
      ? (() => {
          const b = calculateSusBreakdown(sess.susAnswers);
          const interp = getSusInterpretation(b.totalScore);
          return { ...b, interpretation: interp };
        })()
      : null;

  return c.json({
    profileFields: study.profileFields ?? [],
    session: {
      id: sess.id,
      participantCode,
      participantName: sess.participantName || 'Anonim',
      participantProfile: sess.participantProfile ?? {},
      inviteSource: sess.inviteSource ?? 'unknown',
      status: sess.status,
      viewportBucket: sess.viewportBucket,
      viewportW: sess.viewportW,
      viewportH: sess.viewportH,
      startedAt: sess.startedAt,
      completedAt: sess.completedAt,
      hasReplay: sess.replayBytesTotal > 0,
      excludedFromStats: sess.excludedFromStats,
      susScore: sess.susScore,
    },
    susBreakdown,
    missionResults: enrichedResults,
    customSurveyAnswers,
    replayNotes: notes,
  });
});

analyticsRoutes.patch('/:studyId/sessions/:sessionId/exclude', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = excludeSessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload pengecualian sesi tidak valid.');
  }

  const [updated] = await db
    .update(sessions)
    .set({ excludedFromStats: parsed.data.excluded })
    .where(
      and(
        eq(sessions.id, sessionId),
        eq(sessions.studyId, studyId),
        eq(sessions.isPreview, false),
      ),
    )
    .returning({ id: sessions.id, excludedFromStats: sessions.excludedFromStats });

  if (!updated) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  invalidateStudyAnalyticsCache(studyId);
  return c.json({ session: updated });
});

analyticsRoutes.post('/:studyId/sessions/bulk-delete', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = bulkDeleteSessionsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Permintaan hapus sesi tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const { deletedCount } = await bulkDeleteSessionsAndRenumber(studyId, parsed.data);
  invalidateStudyAnalyticsCache(studyId);
  return c.json({ ok: true, deletedCount });
});

analyticsRoutes.delete('/:studyId/sessions/:sessionId', async (c) => {
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const { deleted } = await deleteSingleSessionAndRenumber(studyId, sessionId);
  if (!deleted) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  invalidateStudyAnalyticsCache(studyId);
  return c.json({ ok: true, deletedCount: 1 });
});

analyticsRoutes.get('/:studyId/sessions/:sessionId/replay', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error, study } = await getOwnedStudy(c, studyId, user.sub);
  if (error || !study) return error;

  const [sess] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.studyId, studyId)));
  if (!sess) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');

  const cachedReplay =
    sess.status === 'completed'
      ? getCachedReplayEvents(sessionId, sess.replayBytesTotal)
      : undefined;

  const [prevRows, nextRows, nextIssueRows, chunks, results, studyMissions, clicks, issueList, studyQuestions, sessionSurveyAnswers] = await Promise.all([
    sess.participantSeq !== null
      ? db
          .select({ id: sessions.id, participantSeq: sessions.participantSeq })
          .from(sessions)
          .where(
            and(
              eq(sessions.studyId, studyId),
              eq(sessions.isPreview, false),
              lt(sessions.participantSeq, sess.participantSeq),
            ),
          )
          .orderBy(desc(sessions.participantSeq))
          .limit(1)
      : Promise.resolve([]),
    sess.participantSeq !== null
      ? db
          .select({ id: sessions.id, participantSeq: sessions.participantSeq })
          .from(sessions)
          .where(
            and(
              eq(sessions.studyId, studyId),
              eq(sessions.isPreview, false),
              gt(sessions.participantSeq, sess.participantSeq),
            ),
          )
          .orderBy(asc(sessions.participantSeq))
          .limit(1)
      : Promise.resolve([]),
    sess.participantSeq !== null
      ? db
          .selectDistinct({
            id: sessions.id,
            participantSeq: sessions.participantSeq,
          })
          .from(sessions)
          .innerJoin(missionResults, eq(missionResults.sessionId, sessions.id))
          .where(
            and(
              eq(sessions.studyId, studyId),
              eq(sessions.isPreview, false),
              eq(sessions.excludedFromStats, false),
              gt(sessions.participantSeq, sess.participantSeq),
              or(
                gt(missionResults.wrongClickCount, 0),
                gt(missionResults.rageClickCount, 0),
                gt(missionResults.deadClickCount, 0),
                gt(missionResults.offPathCount, 0),
                eq(missionResults.usedHint, true),
                inArray(missionResults.status, ['give_up', 'drop_off']),
              ),
            ),
          )
          .orderBy(asc(sessions.participantSeq))
          .limit(1)
      : Promise.resolve([]),
    cachedReplay
      ? Promise.resolve([])
      : db
          .select({
            payloadGzip: replayChunks.payloadGzip,
            firstTimestampMs: replayChunks.firstTimestampMs,
            lastTimestampMs: replayChunks.lastTimestampMs,
          })
          .from(replayChunks)
          .where(eq(replayChunks.sessionId, sessionId))
          .orderBy(asc(replayChunks.chunkIndex)),
    db
      .select()
      .from(missionResults)
      .where(eq(missionResults.sessionId, sessionId)),
    db
      .select({
        id: missions.id,
        orderIndex: missions.orderIndex,
        title: missions.title,
      })
      .from(missions)
      .where(eq(missions.studyId, studyId))
      .orderBy(asc(missions.orderIndex)),
    db
      .select({
        isWrongClick: clickEvents.isWrongClick,
        isRageClick: clickEvents.isRageClick,
        isDeadClick: clickEvents.isDeadClick,
        timestampMs: clickEvents.timestampMs,
      })
      .from(clickEvents)
      .where(
        and(
          eq(clickEvents.sessionId, sessionId),
          or(
            eq(clickEvents.isWrongClick, true),
            eq(clickEvents.isRageClick, true),
            eq(clickEvents.isDeadClick, true),
          ),
        ),
      )
      .orderBy(asc(clickEvents.timestampMs)),
    db
      .select({
        id: studyIssues.id,
        title: studyIssues.title,
        severity: studyIssues.severity,
        tag: studyIssues.tag,
        status: studyIssues.status,
      })
      .from(studyIssues)
      .where(eq(studyIssues.studyId, studyId))
      .orderBy(desc(studyIssues.severity), desc(studyIssues.createdAt)),
    db
      .select({
        id: surveyQuestions.id,
        orderIndex: surveyQuestions.orderIndex,
        questionType: surveyQuestions.questionType,
        prompt: surveyQuestions.prompt,
      })
      .from(surveyQuestions)
      .where(eq(surveyQuestions.studyId, studyId))
      .orderBy(asc(surveyQuestions.orderIndex)),
    db
      .select({
        questionId: surveyAnswers.questionId,
        answerValue: surveyAnswers.answerValue,
      })
      .from(surveyAnswers)
      .where(eq(surveyAnswers.sessionId, sessionId)),
  ]);

  const prevRow = prevRows[0] ?? null;
  const nextRow = nextRows[0] ?? null;
  const nextIssueRow = nextIssueRows[0] ?? null;
  const adjacentSessions = {
    prev: prevRow
      ? { id: prevRow.id, participantCode: `R${prevRow.participantSeq ?? '?'}` }
      : null,
    next: nextRow
      ? { id: nextRow.id, participantCode: `R${nextRow.participantSeq ?? '?'}` }
      : null,
    nextIssue: nextIssueRow
      ? { id: nextIssueRow.id, participantCode: `R${nextIssueRow.participantSeq ?? '?'}` }
      : null,
  };

  let events: unknown[];
  let replayRanges: { start: number; end: number }[];
  if (cachedReplay) {
    events = cachedReplay.events;
    replayRanges = cachedReplay.replayRanges;
  } else {
    events = [];
    replayRanges = [];
    const decodedChunks = await Promise.all(
      chunks.map(async (ch) => {
        try {
          const unzipped = await gunzipAsync(ch.payloadGzip);
          const parsed = JSON.parse(unzipped.toString('utf-8'));
          if (Array.isArray(parsed) && parsed.length > 0) {
            return {
              parsed,
              range: { start: ch.firstTimestampMs, end: ch.lastTimestampMs },
            };
          }
        } catch {
          // skip corrupt chunk
        }
        return null;
      }),
    );
    for (const item of decodedChunks) {
      if (!item) continue;
      events.push(...item.parsed);
      replayRanges.push(item.range);
    }
    if (sess.status === 'completed') {
      setCachedReplayEvents(sessionId, sess.replayBytesTotal, { events, replayRanges });
    }
  }

  const missionMap = new Map(studyMissions.map((m) => [m.id, m]));

  const markers: {
    type:
      | 'task_start'
      | 'hint_opened'
      | 'wrong_click'
      | 'off_path'
      | 'rage_click'
      | 'dead_click'
      | 'task_end'
      | 'note';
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
    if (r.offPathCount > 0) {
      const approxTs = r.endedAt
        ? Math.round((r.startedAt.getTime() + r.endedAt.getTime()) / 2)
        : r.startedAt.getTime() + 2000;
      markers.push({
        type: 'off_path',
        label: `Keluar Jalur ${prefix} (${r.offPathCount}x)`,
        timestampMs: approxTs,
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
    if (cl.isDeadClick) {
      markers.push({
        type: 'dead_click',
        label: 'Dead Click',
        timestampMs: cl.timestampMs,
      });
    }
  }

  const firstEventTs =
    (events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
  const participantCode = `R${sess.participantSeq ?? '?'}`;
  const notesList = await getSessionReplayNotes(studyId, sessionId, participantCode, firstEventTs, {
    missions: studyMissions,
    issues: issueList,
  });

  for (const n of notesList) {
    const snippet = n.note.length > 36 ? `${n.note.slice(0, 35)}…` : n.note;
    markers.push({
      type: 'note',
      label: n.tag ? `${n.tag}: ${snippet}` : snippet,
      timestampMs: n.timestampMs,
    });
  }

  markers.sort((a, b) => a.timestampMs - b.timestampMs);

  const enrichedResults = results
    .map((r) => ({
      ...r,
      feedbackTags: r.feedbackTags ?? [],
      missionTitle: missionMap.get(r.missionId)?.title ?? '',
      orderIndex: missionMap.get(r.missionId)?.orderIndex ?? 0,
      startedAtMs: r.startedAt.getTime(),
      autoFlags: buildAutoIssueFlags({
        status: r.status as MissionResultStatus,
        usedHint: r.usedHint,
        hintSource: r.hintSource as HintSource,
        wrongClickCount: r.wrongClickCount,
        offPathCount: r.offPathCount,
        rageClickCount: r.rageClickCount,
        deadClickCount: r.deadClickCount,
        seqScore: r.seqScore,
      }),
    }))
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const answerMap = new Map(sessionSurveyAnswers.map((a) => [a.questionId, a.answerValue]));
  const customAnswers = studyQuestions.map((q) => ({
    questionId: q.id,
    orderIndex: q.orderIndex,
    questionType: q.questionType,
    prompt: q.prompt,
    answerValue: answerMap.get(q.id) ?? '',
  }));

  return c.json({
    studyTitle: study.title,
    profileFields: study.profileFields ?? [],
    adjacentSessions,
    session: {
      id: sess.id,
      participantCode,
      participantName: sess.participantName || 'Anonim',
      participantProfile: sess.participantProfile ?? {},
      inviteSource: sess.inviteSource ?? 'unknown',
      status: sess.status,
      viewportBucket: sess.viewportBucket,
      susScore: sess.susScore,
      startedAt: sess.startedAt,
      completedAt: sess.completedAt,
      excludedFromStats: sess.excludedFromStats,
      replayBytesTotal: sess.replayBytesTotal,
      maxReplayBytes: env.MAX_REPLAY_BYTES_PER_SESSION,
    },
    events,
    replayRanges,
    missionMarkers: markers,
    missionResults: enrichedResults,
    customAnswers,
    replayNotes: notesList,
    studyIssues: issueList,
  });
});

// ============================================================
// REPLAY NOTES & ISSUE SYNTHESIS BOARD
// ============================================================

analyticsRoutes.post('/:studyId/sessions/:sessionId/notes', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const [sess] = await db
    .select({ id: sessions.id, participantSeq: sessions.participantSeq })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.studyId, studyId)));
  if (!sess) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');

  const body = await c.req.json().catch(() => null);
  const parsed = createReplayNoteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Catatan replay tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const d = parsed.data;
  let resolvedIssueId = d.issueId ?? null;
  let createdIssue: typeof studyIssues.$inferSelect | null = null;

  if (d.newIssueTitle) {
    const [newIss] = await db
      .insert(studyIssues)
      .values({
        studyId,
        missionId: d.missionId ?? null,
        title: d.newIssueTitle,
        description: d.note,
        severity: d.newIssueSeverity ?? 2,
        status: 'open',
        tag: d.newIssueTag ?? d.tag ?? '',
      })
      .returning();
    createdIssue = newIss;
    resolvedIssueId = newIss.id;
  } else if (resolvedIssueId) {
    const [existingIssue] = await db
      .select({ id: studyIssues.id })
      .from(studyIssues)
      .where(and(eq(studyIssues.id, resolvedIssueId), eq(studyIssues.studyId, studyId)));
    if (!existingIssue) {
      return apiError(c, 404, 'NOT_FOUND', 'Isu UX tidak ditemukan.');
    }
  }

  const [createdNote] = await db
    .insert(replayNotes)
    .values({
      studyId,
      sessionId,
      missionId: d.missionId ?? null,
      issueId: resolvedIssueId,
      timestampMs: d.timestampMs,
      note: d.note,
      tag: d.tag,
    })
    .returning();

  const [firstChunkRows, missionRows, issueRows] = await Promise.all([
    db
      .select({ firstTimestampMs: replayChunks.firstTimestampMs })
      .from(replayChunks)
      .where(eq(replayChunks.sessionId, sessionId))
      .orderBy(asc(replayChunks.chunkIndex))
      .limit(1),
    d.missionId
      ? db
          .select({ id: missions.id, orderIndex: missions.orderIndex, title: missions.title })
          .from(missions)
          .where(and(eq(missions.id, d.missionId), eq(missions.studyId, studyId)))
      : Promise.resolve([]),
    createdIssue
      ? Promise.resolve([{ id: createdIssue.id, title: createdIssue.title, severity: createdIssue.severity }])
      : resolvedIssueId
        ? db
            .select({ id: studyIssues.id, title: studyIssues.title, severity: studyIssues.severity })
            .from(studyIssues)
            .where(and(eq(studyIssues.id, resolvedIssueId), eq(studyIssues.studyId, studyId)))
        : Promise.resolve([]),
  ]);

  const firstEventTs = firstChunkRows[0]?.firstTimestampMs ?? d.timestampMs;
  const baseTs = firstEventTs > 0 ? firstEventTs : createdNote.timestampMs;
  const m = missionRows[0];
  const iss = issueRows[0];
  const enrichedNote = {
    id: createdNote.id,
    studyId: createdNote.studyId,
    sessionId: createdNote.sessionId,
    participantCode: `R${sess.participantSeq ?? '?'}`,
    missionId: createdNote.missionId,
    missionOrderIndex: m?.orderIndex ?? null,
    missionTitle: m?.title ?? null,
    issueId: createdNote.issueId,
    issueTitle: iss?.title ?? null,
    issueSeverity: iss ? Math.max(0, Math.min(4, iss.severity)) : null,
    timestampMs: createdNote.timestampMs,
    offsetMs: Math.max(0, createdNote.timestampMs - baseTs),
    note: createdNote.note,
    tag: createdNote.tag,
    createdAt: createdNote.createdAt.toISOString(),
  };

  invalidateStudyAnalyticsCache(studyId);
  return c.json({ note: enrichedNote, createdIssue }, 201);
});

analyticsRoutes.patch('/:studyId/notes/:noteId', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, noteId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateReplayNoteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Pembaruan catatan tidak valid.');
  }

  const [existing] = await db
    .select()
    .from(replayNotes)
    .where(and(eq(replayNotes.id, noteId), eq(replayNotes.studyId, studyId)));
  if (!existing) {
    return apiError(c, 404, 'NOT_FOUND', 'Catatan tidak ditemukan.');
  }

  const [updated] = await db
    .update(replayNotes)
    .set(parsed.data)
    .where(eq(replayNotes.id, noteId))
    .returning();

  invalidateStudyAnalyticsCache(studyId);
  return c.json({ note: updated });
});

analyticsRoutes.delete('/:studyId/notes/:noteId', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, noteId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const deleted = await db
    .delete(replayNotes)
    .where(and(eq(replayNotes.id, noteId), eq(replayNotes.studyId, studyId)))
    .returning({ id: replayNotes.id });

  if (deleted.length === 0) {
    return apiError(c, 404, 'NOT_FOUND', 'Catatan tidak ditemukan.');
  }
  invalidateStudyAnalyticsCache(studyId);
  return c.json({ ok: true });
});

analyticsRoutes.get('/:studyId/issues', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const segFilters = parseSegmentationFilters(c);
  let preloadedSessions: { id: string; participantSeq: number | null }[] | undefined;
  if (hasActiveSegmentationFilters(segFilters)) {
    const allSess = await db
      .select({
        id: sessions.id,
        participantSeq: sessions.participantSeq,
        viewportBucket: sessions.viewportBucket,
        participantProfile: sessions.participantProfile,
        inviteSource: sessions.inviteSource,
        status: sessions.status,
        startedAt: sessions.startedAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.studyId, studyId),
          eq(sessions.isPreview, false),
          eq(sessions.excludedFromStats, false),
        ),
      );
    preloadedSessions = allSess
      .filter((s) => matchesAnalyticsSegment(s, segFilters))
      .map((s) => ({ id: s.id, participantSeq: s.participantSeq }));
  }

  const [data, retests] = await Promise.all([
    getStudyIssuesWithEvidence(studyId, preloadedSessions ? { sessions: preloadedSessions } : undefined),
    db.select({ issueId: studyRetests.issueId, studyId: studyRetests.targetStudyId })
      .from(studyRetests).where(eq(studyRetests.sourceStudyId, studyId))
      .orderBy(desc(studyRetests.beforeCutoff)),
  ]);
  return c.json({ ...data, retests });
});

analyticsRoutes.post('/:studyId/issues', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = createStudyIssueSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data isu UX tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const d = parsed.data;
  const [created] = await db
    .insert(studyIssues)
    .values({
      studyId,
      missionId: d.missionId ?? null,
      title: d.title,
      description: d.description,
      recommendation: d.recommendation,
      severity: d.severity,
      status: d.status,
      tag: d.tag,
    })
    .returning();

  invalidateStudyAnalyticsCache(studyId);
  return c.json({ issue: created }, 201);
});

const mergeFindingSchema = z.object({
  resultId: z.string().uuid().optional(),
  noteId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
  missionId: z.string().uuid().nullable().optional(),
  timestampMs: z.number().int().nonnegative().optional(),
  noteText: z.string().trim().max(2000).optional(),
});

analyticsRoutes.post('/:studyId/issues/:issueId/merge-finding', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, issueId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = mergeFindingSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Permintaan penggabungan temuan tidak valid.');
  }

  const [issue] = await db
    .select()
    .from(studyIssues)
    .where(and(eq(studyIssues.id, issueId), eq(studyIssues.studyId, studyId)));
  if (!issue) {
    return apiError(c, 404, 'NOT_FOUND', 'Isu UX tidak ditemukan.');
  }

  const d = parsed.data;
  if (d.resultId) {
    const [mr] = await db
      .select({ id: missionResults.id, sessionId: missionResults.sessionId })
      .from(missionResults)
      .innerJoin(sessions, eq(sessions.id, missionResults.sessionId))
      .where(and(eq(missionResults.id, d.resultId), eq(sessions.studyId, studyId)));
    if (!mr) return apiError(c, 404, 'NOT_FOUND', 'Temuan task tidak ditemukan.');
    await db
      .update(missionResults)
      .set({ usabilityIssue: issue.title })
      .where(eq(missionResults.id, d.resultId));
  } else if (d.noteId) {
    const updated = await db
      .update(replayNotes)
      .set({ issueId: issue.id })
      .where(and(eq(replayNotes.id, d.noteId), eq(replayNotes.studyId, studyId)))
      .returning({ id: replayNotes.id });
    if (updated.length === 0) return apiError(c, 404, 'NOT_FOUND', 'Catatan tidak ditemukan.');
  } else if (d.sessionId && d.noteText) {
    const [sess] = await db
      .select({ id: sessions.id, startedAt: sessions.startedAt })
      .from(sessions)
      .where(and(eq(sessions.id, d.sessionId), eq(sessions.studyId, studyId)));
    if (!sess) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    await db.insert(replayNotes).values({
      studyId,
      sessionId: sess.id,
      missionId: d.missionId ?? issue.missionId ?? null,
      issueId: issue.id,
      timestampMs: d.timestampMs ?? sess.startedAt.getTime(),
      note: d.noteText,
      tag: issue.tag || 'Kutipan',
    });
  } else {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Sertakan resultId, noteId, atau sessionId + noteText.');
  }

  invalidateStudyAnalyticsCache(studyId);
  return c.json({ ok: true });
});

analyticsRoutes.patch('/:studyId/issues/:issueId', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, issueId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const body = await c.req.json().catch(() => null);
  const parsed = updateStudyIssueSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Pembaruan isu tidak valid.');
  }

  const [existing] = await db
    .select({ id: studyIssues.id })
    .from(studyIssues)
    .where(and(eq(studyIssues.id, issueId), eq(studyIssues.studyId, studyId)));
  if (!existing) {
    return apiError(c, 404, 'NOT_FOUND', 'Isu UX tidak ditemukan.');
  }

  const [updated] = await db
    .update(studyIssues)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(studyIssues.id, issueId))
    .returning();

  invalidateStudyAnalyticsCache(studyId);
  return c.json({ issue: updated });
});

analyticsRoutes.delete('/:studyId/issues/:issueId', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId, issueId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const deleted = await db
    .delete(studyIssues)
    .where(and(eq(studyIssues.id, issueId), eq(studyIssues.studyId, studyId)))
    .returning({ id: studyIssues.id });

  if (deleted.length === 0) {
    return apiError(c, 404, 'NOT_FOUND', 'Isu UX tidak ditemukan.');
  }
  invalidateStudyAnalyticsCache(studyId);
  return c.json({ ok: true });
});
