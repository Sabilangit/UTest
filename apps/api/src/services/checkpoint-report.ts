import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { computeNumericMedian, normalizeGuardrailConfig } from '@utest/shared';
import { db } from '../db/index.js';
import { missionResults, missions, missionTraces, replayChunks, sessions } from '../db/schema.js';
import { resolveExpiredDropOffs } from './dropoff-resolver.js';
import { matchesMissionConfigVersion } from './mission-trace.js';
import { matchesAnalyticsSegment, type AnalyticsSegmentationFilters } from './report-tables.js';

export async function getCheckpointReport(
  studyId: string,
  baseUrl: string,
  mission: typeof missions.$inferSelect,
  filters: AnalyticsSegmentationFilters,
  evidence: { checkpointId: string; page: number } | null,
) {
  await resolveExpiredDropOffs(studyId);
  const rows = await db.select({
    sessionId: sessions.id, participantSeq: sessions.participantSeq,
    viewportBucket: sessions.viewportBucket, participantProfile: sessions.participantProfile,
    inviteSource: sessions.inviteSource, statusSession: sessions.status, startedAt: sessions.startedAt,
    status: missionResults.status, usedHint: missionResults.usedHint,
    hintUsedAt: missionResults.hintUsedAt, trace: missionTraces.trace,
  }).from(missionResults)
    .innerJoin(sessions, eq(sessions.id, missionResults.sessionId))
    .leftJoin(missionTraces, and(eq(missionTraces.sessionId, sessions.id), eq(missionTraces.missionId, mission.id)))
    .where(and(
      eq(missionResults.missionId, mission.id),
      eq(sessions.studyId, studyId),
      eq(sessions.isPreview, false),
      eq(sessions.excludedFromStats, false),
    ))
    .orderBy(asc(sessions.participantSeq));

  const matchRow = (row: typeof rows[number]) =>
    matchesAnalyticsSegment(
      {
        viewportBucket: row.viewportBucket,
        participantProfile: row.participantProfile,
        inviteSource: row.inviteSource,
        status: row.statusSession,
        startedAt: row.startedAt,
      },
      filters,
    );

  const finished = rows.filter(row => row.status !== 'in_progress' && matchRow(row));
  const active = rows.filter(row => row.status === 'in_progress' && matchRow(row)).length;
  const withTrace = finished.filter(row =>
    matchesMissionConfigVersion(row.trace?.configVersion, baseUrl, mission),
  );
  const tracked = withTrace.filter(row => row.trace?.outcome === row.status);
  const partial = withTrace.filter(row => row.trace?.outcome !== row.status);
  const config = normalizeGuardrailConfig(mission.guardrailConfig);
  const strict = config.checkpointOrder === 'strict';
  const required = config.checkpoints.filter(step => step.required !== false);
  const failed = tracked.filter(row => row.status === 'give_up' || row.status === 'drop_off');
  const reached = (row: typeof rows[number], id: string) => row.trace?.reached.find(step => step.checkpointId === id);
  const steps = config.checkpoints.map((step, stepIdx) => {
    const group = tracked.filter(row => reached(row, step.id));
    const requiredIdx = required.findIndex(item => item.id === step.id);
    const next = required[requiredIdx + 1];
    const prevStep = stepIdx > 0 ? config.checkpoints[stepIdx - 1] : null;
    const fromStartSamples: number[] = [];
    const fromPrevSamples: number[] = [];
    for (const row of group) {
      const hit = reached(row, step.id);
      if (!hit || !row.trace) continue;
      if (typeof row.trace.runnerReadyAtMs === 'number' && hit.timestampMs >= row.trace.runnerReadyAtMs) {
        fromStartSamples.push(hit.timestampMs - row.trace.runnerReadyAtMs);
      }
      if (prevStep) {
        const prevHit = reached(row, prevStep.id);
        if (prevHit && hit.timestampMs >= prevHit.timestampMs) {
          fromPrevSamples.push(hit.timestampMs - prevHit.timestampMs);
        }
      } else if (typeof row.trace.runnerReadyAtMs === 'number' && hit.timestampMs >= row.trace.runnerReadyAtMs) {
        fromPrevSamples.push(hit.timestampMs - row.trace.runnerReadyAtMs);
      }
    }
    return {
      id: step.id, label: step.label, reached: group.length,
      partialReached: partial.filter(row => reached(row, step.id)).length,
      unassisted: group.filter(row => row.status === 'success' && !row.usedHint).length,
      assisted: group.filter(row => row.status === 'success' && row.usedHint).length,
      giveUp: group.filter(row => row.status === 'give_up').length,
      dropOff: group.filter(row => row.status === 'drop_off').length,
      stoppedAfter: strict && requiredIdx >= 0 ? failed.filter(row =>
        reached(row, step.id) && (!next || !reached(row, next.id)),
      ).length : null,
      medianTimeFromStartMs: computeNumericMedian(fromStartSamples),
      medianDeltaFromPrevMs: computeNumericMedian(fromPrevSamples),
    };
  });
  const evidenceRows = evidence ? withTrace.flatMap(row => {
    const step = reached(row, evidence.checkpointId);
    if (!step) return [];
    return [{
      sessionId: row.sessionId, participantCode: `R${row.participantSeq ?? '?'}`,
      timestampMs: step.timestampMs, status: row.status, partial: row.trace?.outcome !== row.status,
      hintUsedAtMs: row.hintUsedAt?.getTime() ?? null,
    }];
  }) : [];
  const first = evidence ? evidence.page * 25 : 0;
  const pageRows = evidenceRows.slice(first, first + 25);
  const ranges = pageRows.length ? await db.select({
    sessionId: replayChunks.sessionId, first: replayChunks.firstTimestampMs, last: replayChunks.lastTimestampMs,
  }).from(replayChunks).where(and(
    inArray(replayChunks.sessionId, pageRows.map(row => row.sessionId)),
    sql`${replayChunks.lastTimestampMs} >= ${Math.min(...pageRows.map(row => row.timestampMs))}`,
  )) : [];
  return {
    ended: finished.length, tracked: tracked.length, partial: partial.length, missing: finished.length - withTrace.length,
    active, steps,
    stoppedBeforeFirst: strict && required[0] ? failed.filter(row => !reached(row, required[0].id)).length : null,
    evidence: pageRows.map(row => ({
      ...row, replayAvailable: ranges.some(range => range.sessionId === row.sessionId &&
        row.timestampMs >= range.first && row.timestampMs <= range.last),
    })),
    hasMore: first + 25 < evidenceRows.length,
  };
}
