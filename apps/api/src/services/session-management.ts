import { and, eq, inArray, sql } from 'drizzle-orm';
import { expireStudySessions, INACTIVITY_TIMEOUT_MS } from './dropoff-resolver.js';
import { quotaTotal } from './recruitment.js';
import {
  invalidateIngestSessionById,
  invalidateIngestSessionsByIds,
  invalidateStudyCache,
} from './cache.js';
import { db } from '../db/index.js';
import { sessions, studies, surveyQuestions } from '../db/schema.js';

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Atomically renumbers all non-preview sessions of a study (1..N) using a
 * two-phase negative shift so `sessions_study_seq_uidx (study_id, participant_seq)`
 * never collides regardless of PostgreSQL heap update order.
 */
export async function renumberStudySessionsTx(
  tx: DbTransaction,
  studyId: string,
): Promise<void> {
  await tx.execute(sql`
    WITH ranked AS (
      SELECT
        id,
        ROW_NUMBER() OVER (ORDER BY participant_seq ASC NULLS LAST, started_at ASC, id ASC) AS rn
      FROM sessions
      WHERE study_id = ${studyId} AND is_preview = false
    )
    UPDATE sessions AS s
    SET participant_seq = -(ranked.rn::int)
    FROM ranked
    WHERE s.id = ranked.id
  `);

  await tx.execute(sql`
    UPDATE sessions
    SET participant_seq = -participant_seq
    WHERE study_id = ${studyId} AND is_preview = false AND participant_seq < 0
  `);
}

/**
 * Deletes a single session inside a study-locked transaction and renumbers
 * remaining non-preview sessions when a non-preview session was removed.
 */
export async function deleteSingleSessionAndRenumber(
  studyId: string,
  sessionId: string,
): Promise<{ deleted: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM studies WHERE id = ${studyId} FOR UPDATE`);

    const [deleted] = await tx
      .delete(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.studyId, studyId)))
      .returning({ id: sessions.id, isPreview: sessions.isPreview });

    if (!deleted) {
      return { deleted: false };
    }

    if (!deleted.isPreview) {
      await renumberStudySessionsTx(tx, studyId);
    }
    invalidateIngestSessionById(deleted.id);

    return { deleted: true };
  });
}

/**
 * Deletes selected non-preview sessions or resets all non-preview sessions
 * for a study inside a study-locked transaction, then renumbers remaining ones.
 */
export async function bulkDeleteSessionsAndRenumber(
  studyId: string,
  opts: { sessionIds?: string[]; deleteAll?: boolean },
): Promise<{ deletedCount: number }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM studies WHERE id = ${studyId} FOR UPDATE`);

    if (opts.deleteAll === true) {
      const deleted = await tx
        .delete(sessions)
        .where(and(eq(sessions.studyId, studyId), eq(sessions.isPreview, false)))
        .returning({ id: sessions.id });
      invalidateIngestSessionsByIds(deleted.map((r) => r.id));

      return { deletedCount: deleted.length };
    }

    const uniqueIds = Array.from(new Set(opts.sessionIds ?? []));
    if (uniqueIds.length === 0) {
      return { deletedCount: 0 };
    }

    const deleted = await tx
      .delete(sessions)
      .where(
        and(
          eq(sessions.studyId, studyId),
          eq(sessions.isPreview, false),
          inArray(sessions.id, uniqueIds),
        ),
      )
      .returning({ id: sessions.id });

    if (deleted.length > 0) {
      await renumberStudySessionsTx(tx, studyId);
      invalidateIngestSessionsByIds(deleted.map((r) => r.id));
    }

    return { deletedCount: deleted.length };
  });
}

export async function lockSession(tx: DbTransaction, token: string) {
  const [found] = await tx.select({ studyId: sessions.studyId }).from(sessions)
    .where(eq(sessions.sessionToken, token));
  if (!found) return null;
  const [study] = await tx.select().from(studies).where(eq(studies.id, found.studyId)).for('update');
  if (!study) return null;
  const [session] = await tx.select().from(sessions).where(eq(sessions.sessionToken, token)).for('update');
  if (!session) return null;
  if (study.segmentQuota && !session.isPreview && session.status === 'in_progress' &&
      session.lastActivityAt.getTime() < Date.now() - INACTIVITY_TIMEOUT_MS) {
    await expireStudySessions(tx, study.id);
    return { session: { ...session, status: 'abandoned' as const }, study };
  }
  return { session, study };
}

export async function needsStudySurvey(
  connection: Pick<DbTransaction, '$count'>,
  study: Pick<typeof studies.$inferSelect, 'id' | 'enableSus'>,
): Promise<boolean> {
  return study.enableSus || await connection.$count(surveyQuestions, eq(surveyQuestions.studyId, study.id)) > 0;
}

export async function finishSessionTx(
  tx: DbTransaction,
  sessionId: string,
  study: typeof studies.$inferSelect,
  now: Date,
): Promise<void> {
  const [finished] = await tx.update(sessions)
    .set({ status: 'completed', completedAt: now, lastActivityAt: now })
    .where(and(eq(sessions.id, sessionId), eq(sessions.status, 'in_progress'), eq(sessions.isPreview, false)))
    .returning({ id: sessions.id });
  const cap = study.segmentQuota ? quotaTotal(study.segmentQuota) : study.maxRespondents;
  if (!finished || cap === null || study.status !== 'active') return;

  const completed = await tx.$count(sessions, and(
    eq(sessions.studyId, study.id), eq(sessions.status, 'completed'), eq(sessions.isPreview, false),
  ));
  if (completed >= cap) {
    await tx.update(studies).set({ status: 'closed', updatedAt: now }).where(eq(studies.id, study.id));
    invalidateStudyCache(study.id, study.shortCode);
  }
}
