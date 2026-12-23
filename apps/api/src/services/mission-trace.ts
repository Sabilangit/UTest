import { createHash } from 'node:crypto';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { normalizeGuardrailConfig, type MissionTrace } from '@utest/shared';
import { db } from '../db/index.js';
import { missions, missionResults, missionTraces, sessions } from '../db/schema.js';

function hashMissionConfig(
  baseUrl: string,
  mission: typeof missions.$inferSelect,
  showBriefingBeforeStart: boolean,
): string {
  const { startUrl, successType, successValue, instruction, contextText, hintText } = mission;
  const guard = {
    ...normalizeGuardrailConfig(mission.guardrailConfig),
    showBriefingBeforeStart,
  };
  const keys = new Set<string>();
  const fields = { baseUrl, startUrl, successType, successValue, instruction, contextText, hintText, guard };
  JSON.stringify(fields, (key, value) => { keys.add(key); return value; });
  return createHash('sha256').update(JSON.stringify(fields, [...keys].sort())).digest('hex');
}

export function missionConfigVersion(baseUrl: string, mission: typeof missions.$inferSelect): string {
  return hashMissionConfig(baseUrl, mission, true);
}

export function matchesMissionConfigVersion(
  storedVersion: string | null | undefined,
  baseUrl: string,
  mission: typeof missions.$inferSelect,
): boolean {
  if (!storedVersion) return false;
  return (
    storedVersion === hashMissionConfig(baseUrl, mission, true) ||
    storedVersion === hashMissionConfig(baseUrl, mission, false)
  );
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function writeMissionTrace(tx: Transaction, sessionId: string, trace: MissionTrace) {
  await tx.insert(missionTraces).values({ sessionId, missionId: trace.missionId, trace }).onConflictDoUpdate({
    target: [missionTraces.sessionId, missionTraces.missionId],
    set: { trace },
    setWhere: sql`(${missionTraces.trace}->>'revision')::int < ${trace.revision}
      OR ${missionTraces.trace}->>'configVersion' <> ${trace.configVersion}`,
  });
}

export async function recordMissionTrace(
  tx: Transaction,
  session: typeof sessions.$inferSelect,
  baseUrl: string,
  mission: typeof missions.$inferSelect,
  trace: MissionTrace,
): Promise<'written' | 'stale' | 'invalid' | 'unavailable'> {
  const config = normalizeGuardrailConfig(mission.guardrailConfig);
  if (trace.missionId !== mission.id) return 'invalid';
  const currentVersion = missionConfigVersion(baseUrl, mission);
  if (!matchesMissionConfigVersion(trace.configVersion, baseUrl, mission)) return 'stale';
  if (session.isPreview) {
    const previewVersion = session.previewMissionVersions?.[mission.id];
    if (!previewVersion || !matchesMissionConfigVersion(previewVersion, baseUrl, mission)) {
      return 'stale';
    }
  } else {
    if (trace.previewPath !== undefined || config.checkpoints.length === 0) return 'invalid';
    const [result] = await tx.select({ id: missionResults.id }).from(missionResults).where(and(
      eq(missionResults.sessionId, session.id), eq(missionResults.missionId, mission.id),
    ));
    if (!result || session.status === 'abandoned') return 'unavailable';
  }
  const ids = new Set(config.checkpoints.map(step => step.id));
  if (trace.reached.some(step => !ids.has(step.checkpointId))) return 'invalid';

  let snapshot: MissionTrace = { ...trace, configVersion: currentVersion };
  if (!session.isPreview) {
    const [existing] = await tx.select({ trace: missionTraces.trace }).from(missionTraces)
      .where(and(eq(missionTraces.missionId, mission.id), eq(missionTraces.sessionId, session.id)));
    const prior = existing?.trace;
    if (matchesMissionConfigVersion(prior?.configVersion, baseUrl, mission) && prior) {
      if (prior.revision >= trace.revision || (prior.outcome && !trace.outcome)) return 'written';
      const reached = new Map(trace.reached.map(step => [step.checkpointId, step]));
      for (const step of prior.reached) {
        const newer = reached.get(step.checkpointId);
        if (!newer || step.timestampMs <= newer.timestampMs) reached.set(step.checkpointId, step);
      }
      snapshot = {
        ...trace,
        configVersion: currentVersion,
        runnerReadyAtMs: Math.min(prior.runnerReadyAtMs, trace.runnerReadyAtMs),
        reached: [...reached.values()].sort((a, b) => a.timestampMs - b.timestampMs),
      };
    }
  }
  await writeMissionTrace(tx, session.id, snapshot);
  return 'written';
}

export async function getPreflight(studyId: string, baseUrl: string, studyMissions: (typeof missions.$inferSelect)[]) {
  const previewRuns = await db.select({
    id: sessions.id, versions: sessions.previewMissionVersions, startedAt: sessions.startedAt,
  }).from(sessions).where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, true)))
    .orderBy(desc(sessions.startedAt), desc(sessions.id));

  const matchedRuns = studyMissions.map((mission) => ({
    mission,
    run: previewRuns.find((item) => item.versions?.[mission.id]),
  }));

  const lookupPairs = matchedRuns
    .filter((entry): entry is { mission: typeof missions.$inferSelect; run: (typeof previewRuns)[number] } => Boolean(entry.run))
    .map((entry) => and(eq(missionTraces.sessionId, entry.run.id), eq(missionTraces.missionId, entry.mission.id)));

  const traceRows = lookupPairs.length > 0
    ? await db
        .select({
          sessionId: missionTraces.sessionId,
          missionId: missionTraces.missionId,
          trace: missionTraces.trace,
        })
        .from(missionTraces)
        .where(lookupPairs.length === 1 ? lookupPairs[0] : or(...lookupPairs))
    : [];

  const traceMap = new Map(traceRows.map((row) => [`${row.sessionId}:${row.missionId}`, row.trace]));

  return matchedRuns.map(({ mission, run }) => {
    const trace = run ? traceMap.get(`${run.id}:${mission.id}`) : undefined;
    const reachedIds = trace?.reached.map(step => step.checkpointId) ?? [];
    const config = normalizeGuardrailConfig(mission.guardrailConfig);
    const requiredReached = !config.checkpointEnforce || config.checkpoints.every(
      step => step.required === false || reachedIds.includes(step.id),
    );
    const matchesVersion = matchesMissionConfigVersion(run?.versions?.[mission.id], baseUrl, mission);
    const state = run && !matchesVersion ? 'stale'
      : !trace ? 'untested'
      : trace.outcome === 'success' && requiredReached ? 'passed'
      : trace.outcome || trace.reached.length > 0 ? 'incomplete' : 'ready';
    return {
      missionId: mission.id, state, reachedIds, manual: mission.successType === 'manual',
      previewPath: trace?.previewPath, lastCheckedAt: trace?.endedAtMs ?? trace?.runnerReadyAtMs ?? null,
    };
  });
}
