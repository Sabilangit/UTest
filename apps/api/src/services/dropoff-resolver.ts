import { and, eq, lt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { missionResults, sessions, studies } from '../db/schema.js';

export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function expireStudySessions(tx: Transaction, studyId: string, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - INACTIVITY_TIMEOUT_MS);
  const expiredSessions = await tx.update(sessions).set({ status: 'abandoned' })
    .where(and(
      eq(sessions.studyId, studyId), eq(sessions.status, 'in_progress'),
      eq(sessions.isPreview, false), lt(sessions.lastActivityAt, cutoff),
    )).returning({ id: sessions.id, lastActivityAt: sessions.lastActivityAt });
  for (const session of expiredSessions) {
    await tx.update(missionResults).set({ status: 'drop_off', endedAt: new Date(session.lastActivityAt.getTime() + INACTIVITY_TIMEOUT_MS) })
      .where(and(eq(missionResults.sessionId, session.id), eq(missionResults.status, 'in_progress')));
  }
}

export async function resolveExpiredDropOffs(studyId: string): Promise<void> {
  await db.transaction(async tx => {
    await tx.select({ id: studies.id }).from(studies).where(eq(studies.id, studyId)).for('update');
    await expireStudySessions(tx, studyId);
  });
}
