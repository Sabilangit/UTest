import zlib from 'node:zlib';
import { Hono, type Context } from 'hono';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  buildAutoIssueFlags,
  bulkDeleteSessionsSchema,
  createReplayNoteSchema,
  createStudyIssueSchema,
  extractScreenId,
  normalizeUrl,
  screenPageUrl,
  updateQualitativeSchema,
  updateReplayNoteSchema,
  updateStudyIssueSchema,
  type HintSource,
  type MissionResultStatus,
  type ViewportBucket,
} from '@utest/shared';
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
} from '../db/schema.js';
import { getCheckpointReport } from '../services/checkpoint-report.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { getOwnedStudy } from '../utils/study-access.js';
import { apiError } from '../utils/api-error.js';
import {
  getSessionReplayNotes,
  getStudyIssuesWithEvidence,
} from '../services/issue-synthesis.js';
import {
  getStudyAnalyticsAndTables,
  type AnalyticsSegmentationFilters,
} from '../services/report-tables.js';
import {
  bulkDeleteSessionsAndRenumber,
  deleteSingleSessionAndRenumber,
} from '../services/session-management.js';

export const analyticsRoutes = new Hono<{ Variables: AuthVariables }>();

analyticsRoutes.use('*', requireAuth);

function parseSegmentationFilters(c: Context): AnalyticsSegmentationFilters {
  const rawViewport = c.req.query('viewport');
  const viewport: ViewportBucket | undefined =
    rawViewport === 'desktop' || rawViewport === 'tablet' || rawViewport === 'mobile'
      ? rawViewport
      : undefined;
  const profileFieldId = c.req.query('profileField')?.trim() || undefined;
  const profileValue = c.req.query('profileValue')?.trim() || undefined;
  return { viewport, profileFieldId, profileValue };
}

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

analyticsRoutes.get('/:studyId/analytics', async (c) => {
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const data = await getStudyAnalyticsAndTables(studyId, parseSegmentationFilters(c));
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

  const data = await getStudyAnalyticsAndTables(studyId, parseSegmentationFilters(c));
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
    .where(eq(clickEvents.studyId, studyId))
    .orderBy(asc(clickEvents.timestampMs));

  const validClicks = allClicks.filter((cl) => nonPreviewIds.has(cl.sessionId));
  let pageUrls = Array.from(new Set(validClicks.map((cl) => cl.pageUrl))).sort();

  let screenNames: Record<string, string> | undefined;
  let prototypeScreenImageUrl: string | null = null;
  let prototypeScreenDims: { w: number; h: number } | null = null;
  let screenHotspots: {
    id: string;
    label: string;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    actionType: string;
    targetScreenId: string | null;
  }[] = [];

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
      const hsRows = await db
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
            eq(prototypeHotspots.screenId, matchedScreen.id),
          ),
        );
      screenHotspots = hsRows;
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

  const sessionIds = rows.map((s) => s.id);
  const allResults =
    sessionIds.length > 0
      ? await db
          .select()
          .from(missionResults)
          .where(inArray(missionResults.sessionId, sessionIds))
      : [];

  const issueBySession = new Map<string, { issueCount: number; failedTaskCount: number }>();
  for (const r of allResults) {
    const cur = issueBySession.get(r.sessionId) ?? { issueCount: 0, failedTaskCount: 0 };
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
    issueBySession.set(r.sessionId, cur);
  }

  return c.json({
    sessions: rows.map((s) => {
      const counts = issueBySession.get(s.id) ?? { issueCount: 0, failedTaskCount: 0 };
      return {
        id: s.id,
        participantCode: `R${s.participantSeq ?? '?'}`,
        participantName: s.participantName || 'Anonim',
        status: s.status,
        viewportBucket: s.viewportBucket,
        susScore: s.susScore,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        hasReplay: s.replayBytesTotal > 0,
        issueCount: counts.issueCount,
        failedTaskCount: counts.failedTaskCount,
      };
    }),
  });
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
  return c.json({ ok: true, deletedCount });
});

analyticsRoutes.delete('/:studyId/sessions/:sessionId', async (c) => {
  const user = c.get('user');
  const { studyId, sessionId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const { deleted } = await deleteSingleSessionAndRenumber(studyId, sessionId);
  if (!deleted) return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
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

  const orderedSessions = await db
    .select({ id: sessions.id, participantSeq: sessions.participantSeq })
    .from(sessions)
    .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)))
    .orderBy(asc(sessions.participantSeq));
  const curIdx = orderedSessions.findIndex((s) => s.id === sessionId);
  const prevRow = curIdx > 0 ? orderedSessions[curIdx - 1] : null;
  const nextRow =
    curIdx >= 0 && curIdx < orderedSessions.length - 1 ? orderedSessions[curIdx + 1] : null;
  const adjacentSessions = {
    prev: prevRow
      ? { id: prevRow.id, participantCode: `R${prevRow.participantSeq ?? '?'}` }
      : null,
    next: nextRow
      ? { id: nextRow.id, participantCode: `R${nextRow.participantSeq ?? '?'}` }
      : null,
  };

  const chunks = await db
    .select()
    .from(replayChunks)
    .where(eq(replayChunks.sessionId, sessionId))
    .orderBy(asc(replayChunks.chunkIndex));

  const events: unknown[] = [];
  const replayRanges: { start: number; end: number }[] = [];
  for (const ch of chunks) {
    try {
      const jsonStr = zlib.gunzipSync(ch.payloadGzip).toString('utf-8');
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed) && parsed.length > 0) {
        events.push(...parsed);
        replayRanges.push({ start: ch.firstTimestampMs, end: ch.lastTimestampMs });
      }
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
    type:
      | 'task_start'
      | 'hint_opened'
      | 'wrong_click'
      | 'off_path'
      | 'rage_click'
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

  const firstEventTs =
    (events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
  const participantCode = `R${sess.participantSeq ?? '?'}`;
  const [notesList, issueList] = await Promise.all([
    getSessionReplayNotes(studyId, sessionId, participantCode, firstEventTs),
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
  ]);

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

  return c.json({
    studyTitle: study.title,
    adjacentSessions,
    session: {
      id: sess.id,
      participantCode,
      participantName: sess.participantName || 'Anonim',
      status: sess.status,
      viewportBucket: sess.viewportBucket,
      susScore: sess.susScore,
      startedAt: sess.startedAt,
    },
    events,
    replayRanges,
    missionMarkers: markers,
    missionResults: enrichedResults,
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

  const [firstChunk] = await db
    .select({ firstTimestampMs: replayChunks.firstTimestampMs })
    .from(replayChunks)
    .where(eq(replayChunks.sessionId, sessionId))
    .orderBy(asc(replayChunks.chunkIndex))
    .limit(1);

  const notes = await getSessionReplayNotes(
    studyId,
    sessionId,
    `R${sess.participantSeq ?? '?'}`,
    firstChunk?.firstTimestampMs ?? d.timestampMs,
  );
  const enrichedNote = notes.find((n) => n.id === createdNote.id) ?? null;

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
  return c.json({ ok: true });
});

analyticsRoutes.get('/:studyId/issues', async (c) => {
  await ensureResearchUpgradeSchema();
  const user = c.get('user');
  const { studyId } = c.req.param();
  const { error } = await getOwnedStudy(c, studyId, user.sub);
  if (error) return error;

  const [data, retests] = await Promise.all([
    getStudyIssuesWithEvidence(studyId),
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
      severity: d.severity,
      status: d.status,
      tag: d.tag,
    })
    .returning();

  return c.json({ issue: created }, 201);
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
  return c.json({ ok: true });
});
