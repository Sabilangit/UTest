import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { missionResults, missions, sessions, studies, surveyAnswers, surveyQuestions } from '../db/schema.js';
import { quotaTotal } from './recruitment.js';
import { invalidateStudyCache } from './cache.js';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Candidate = { sessionId: string; completedAt: Date };
export type RecoverySummary = {
  candidates: Candidate[];
  applied: number;
  skipped: number;
  completedBefore: number;
  completedAfter: number;
  closesStudy: boolean;
};

async function inspectCandidates(tx: Transaction, studyId: string, before: Date): Promise<Candidate[]> {
  const [study] = await tx.select().from(studies).where(eq(studies.id, studyId));
  if (!study || study.enableSus) return [];
  if (await tx.$count(surveyQuestions, eq(surveyQuestions.studyId, studyId)) > 0) return [];
  const tasks = await tx.select({ id: missions.id }).from(missions)
    .where(eq(missions.studyId, studyId)).orderBy(missions.orderIndex);
  if (!tasks.length) return [];
  const rows = await tx.select({
    sessionId: sessions.id, status: sessions.status, isPreview: sessions.isPreview,
    currentMissionIndex: sessions.currentMissionIndex, completedAt: sessions.completedAt,
    resultMissionId: missionResults.missionId, resultStatus: missionResults.status,
    endedAt: missionResults.endedAt,
  }).from(sessions).leftJoin(missionResults, eq(missionResults.sessionId, sessions.id))
    .where(and(eq(sessions.studyId, studyId), isNull(sessions.completedAt)));
  const bySession = new Map<string, typeof rows>();
  for (const row of rows) bySession.set(row.sessionId, [...(bySession.get(row.sessionId) ?? []), row]);
  const eligible: Candidate[] = [];
  for (const [sessionId, results] of bySession) {
    const session = results[0];
    const times = results.map(row => row.endedAt);
    if (session.isPreview || !['in_progress', 'abandoned'].includes(session.status) ||
        session.currentMissionIndex !== tasks.length || results.length !== tasks.length ||
        results.some(row => !row.resultMissionId || !tasks.some(task => task.id === row.resultMissionId) ||
          !row.resultStatus || !['success', 'give_up'].includes(row.resultStatus) || !row.endedAt || row.endedAt >= before)) continue;
    eligible.push({ sessionId, completedAt: new Date(Math.max(...times.map(time => time!.getTime()))) });
  }
  if (eligible.length === 0) return [];
  const answeredRows = await tx
    .select({ sessionId: surveyAnswers.sessionId })
    .from(surveyAnswers)
    .where(inArray(surveyAnswers.sessionId, eligible.map((c) => c.sessionId)))
    .groupBy(surveyAnswers.sessionId);
  const answeredSet = new Set(answeredRows.map((r) => r.sessionId));
  return eligible.filter((c) => !answeredSet.has(c.sessionId));
}

export async function recoverLegacySessions(options: {
  studyId: string;
  before: Date;
  applySessionIds?: readonly string[];
}): Promise<RecoverySummary> {
  if (!Number.isFinite(options.before.getTime())) throw new Error('Invalid cutoff date');
  if (options.applySessionIds && new Set(options.applySessionIds).size !== options.applySessionIds.length) {
    throw new Error('Duplicate session IDs');
  }
  return db.transaction(async tx => {
    const [study] = await tx.select().from(studies).where(eq(studies.id, options.studyId)).for('update');
    if (!study) throw new Error('Study not found');
    const completedBefore = await tx.$count(sessions, and(
      eq(sessions.studyId, study.id), eq(sessions.status, 'completed'), eq(sessions.isPreview, false),
    ));
    const candidates = await inspectCandidates(tx, study.id, options.before);
    const selected = options.applySessionIds ? new Set(options.applySessionIds) : null;
    if (selected) {
      const known = new Set(candidates.map(candidate => candidate.sessionId));
      const previouslyApplied = await tx.select({ id: sessions.id }).from(sessions).where(and(
        eq(sessions.studyId, study.id), inArray(sessions.id, [...selected]),
        eq(sessions.status, 'completed'), eq(sessions.isPreview, false),
      ));
      for (const row of previouslyApplied) known.add(row.id);
      if ([...selected].some(id => !known.has(id))) throw new Error('Selected session is not an eligible candidate');
    }
    let applied = 0;
    if (selected) {
      const toApply = candidates.filter(item => selected.has(item.sessionId));
      if (toApply.length > 0) {
        const cases = sql.join(
          toApply.map((item) => sql`WHEN ${item.sessionId} THEN ${item.completedAt.toISOString()}::timestamptz`),
          sql` `,
        );
        const updatedRows = await tx.update(sessions).set({
          status: 'completed',
          completedAt: sql`CASE ${sessions.id} ${cases} END`,
        }).where(and(
          inArray(sessions.id, toApply.map((item) => item.sessionId)),
          isNull(sessions.completedAt),
        )).returning({ id: sessions.id });
        applied = updatedRows.length;
      }
    }
    const completedAfter = completedBefore + (selected ? applied : candidates.length);
    const cap = study.segmentQuota ? quotaTotal(study.segmentQuota) : study.maxRespondents;
    const closesStudy = study.status === 'active' && cap !== null && completedAfter >= cap;
    if (closesStudy) {
      await tx.update(studies).set({ status: 'closed', updatedAt: new Date() }).where(eq(studies.id, study.id));
      invalidateStudyCache(study.id, study.shortCode);
    }
    return { candidates, applied, skipped: selected ? selected.size - applied : 0,
      completedBefore, completedAfter, closesStudy };
  });
}
