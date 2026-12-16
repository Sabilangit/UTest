import { and, eq, lt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { missionResults, sessions } from '../db/schema.js';

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;

export async function resolveExpiredDropOffs(studyId: string): Promise<void> {
  const cutoff = new Date(Date.now() - INACTIVITY_TIMEOUT_MS);

  const expiredSessions = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.studyId, studyId),
        eq(sessions.status, 'in_progress'),
        lt(sessions.lastActivityAt, cutoff),
      ),
    );

  if (expiredSessions.length === 0) return;

  for (const s of expiredSessions) {
    await db
      .update(sessions)
      .set({ status: 'abandoned' })
      .where(and(eq(sessions.id, s.id), eq(sessions.status, 'in_progress')));

    await db
      .update(missionResults)
      .set({ status: 'drop_off', endedAt: new Date() })
      .where(
        and(eq(missionResults.sessionId, s.id), eq(missionResults.status, 'in_progress')),
      );
  }
}
