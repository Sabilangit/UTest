import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { missionResults, sessions, studies } from '../db/schema.js';

export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
const RESOLVE_THROTTLE_MS = 60_000;
const lastResolvedAt = new Map<string, number>();

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function expireStudySessions(tx: Transaction, studyId: string, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - INACTIVITY_TIMEOUT_MS);
  const expiredSessions = await tx.update(sessions).set({ status: 'abandoned' })
    .where(and(
      eq(sessions.studyId, studyId), eq(sessions.status, 'in_progress'),
      eq(sessions.isPreview, false), lt(sessions.lastActivityAt, cutoff),
    )).returning({ id: sessions.id });
  if (expiredSessions.length === 0) return;

  const expiredIds = expiredSessions.map((s) => s.id);
  const timeoutInterval = sql`${INACTIVITY_TIMEOUT_MS} * interval '1 millisecond'`;
  await tx.update(missionResults)
    .set({
      status: 'drop_off',
      endedAt: sql`${sessions.lastActivityAt} + ${timeoutInterval}`,
    })
    .from(sessions)
    .where(and(
      eq(missionResults.sessionId, sessions.id),
      inArray(missionResults.sessionId, expiredIds),
      eq(missionResults.status, 'in_progress'),
    ));
}

export async function resolveExpiredDropOffs(studyId: string): Promise<void> {
  const nowMs = Date.now();
  const prev = lastResolvedAt.get(studyId);
  if (prev !== undefined && nowMs - prev < RESOLVE_THROTTLE_MS) {
    return;
  }
  lastResolvedAt.set(studyId, nowMs);
  if (lastResolvedAt.size > 500) {
    const oldestKey = lastResolvedAt.keys().next().value;
    if (oldestKey) lastResolvedAt.delete(oldestKey);
  }

  // Lock-free fast-path using partial index sessions_active_expiry_idx.
  // Only open a FOR UPDATE transaction when an expired in-progress session actually exists.
  const cutoff = new Date(nowMs - INACTIVITY_TIMEOUT_MS);
  const [stale] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.studyId, studyId),
        eq(sessions.status, 'in_progress'),
        eq(sessions.isPreview, false),
        lt(sessions.lastActivityAt, cutoff),
      ),
    )
    .limit(1);
  if (!stale) return;

  await db.transaction(async (tx) => {
    await tx.select({ id: studies.id }).from(studies).where(eq(studies.id, studyId)).for('update');
    await expireStudySessions(tx, studyId, new Date(nowMs));
  });
}
