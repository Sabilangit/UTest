import { Hono } from 'hono';
import { and, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { ingestClicksSchema, ingestReplaySchema } from '@utest/shared';
import { db } from '../db/index.js';
import { clickEvents, replayChunks, sessions } from '../db/schema.js';
import { env } from '../config/env.js';
import { dynamicCors, parseJsonOrTextBody } from '../middleware/dynamic-cors.js';
import { INACTIVITY_TIMEOUT_MS } from '../services/dropoff-resolver.js';
import {
  getCachedIngestSession,
  setCachedIngestSession,
  shouldRefreshSessionActivity,
} from '../services/cache.js';
import { apiError } from '../utils/api-error.js';

export const ingestRoutes = new Hono();

async function refreshActivity(sessionId: string) {
  if (!shouldRefreshSessionActivity(sessionId)) return;
  const now = new Date();
  await db.update(sessions).set({ lastActivityAt: now }).where(and(
    eq(sessions.id, sessionId), eq(sessions.status, 'in_progress'),
    or(isNull(sessions.quotaSegment), gte(sessions.lastActivityAt, new Date(now.getTime() - INACTIVITY_TIMEOUT_MS))),
  ));
}

ingestRoutes.use('*', dynamicCors);

ingestRoutes.post('/clicks', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = ingestClicksSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload klik tidak valid.');
  }

  const { sessionToken, events } = parsed.data;
  let session = getCachedIngestSession(sessionToken);
  if (!session) {
    const [row] = await db
      .select({
        id: sessions.id,
        studyId: sessions.studyId,
        isPreview: sessions.isPreview,
      })
      .from(sessions)
      .where(eq(sessions.sessionToken, sessionToken));
    if (!row) {
      return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
    }
    session = row;
    setCachedIngestSession(sessionToken, row);
  }

  if (session.isPreview) {
    return c.json({ ok: true });
  }

  await refreshActivity(session.id);

  await db.insert(clickEvents).values(
    events.map((ev) => ({
      studyId: session.studyId,
      sessionId: session.id,
      missionId: ev.missionId ?? null,
      pageUrl: ev.pageUrl,
      viewportBucket: ev.viewportBucket,
      xPct: ev.xPct,
      yPct: ev.yPct,
      pageX: ev.pageX,
      pageY: ev.pageY,
      docW: ev.docW,
      docH: ev.docH,
      isWrongClick: ev.isWrongClick,
      isRageClick: ev.isRageClick,
      isDeadClick: ev.isDeadClick,
      cssSelector: ev.cssSelector,
      elementTag: ev.elementTag,
      elementText: ev.elementText,
      timestampMs: ev.timestampMs,
    })),
  );

  return c.json({ ok: true });
});

ingestRoutes.post('/replay', async (c) => {
  const body = await parseJsonOrTextBody(c);
  const parsed = ingestReplaySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Payload replay tidak valid.');
  }

  const d = parsed.data;
  const [session] = await db
    .select({
      id: sessions.id,
      isPreview: sessions.isPreview,
      replayBytesTotal: sessions.replayBytesTotal,
    })
    .from(sessions)
    .where(eq(sessions.sessionToken, d.sessionToken));

  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  if (session.isPreview) {
    return c.json({ ok: true });
  }

  const buf = Buffer.from(d.payloadGzipBase64, 'base64');
  if (session.replayBytesTotal + buf.length > env.MAX_REPLAY_BYTES_PER_SESSION) {
    await refreshActivity(session.id);
    return apiError(c, 400, 'VALIDATION_ERROR', 'Batas ukuran replay tercapai.');
  }

  const inserted = await db
    .insert(replayChunks)
    .values({
      sessionId: session.id,
      chunkIndex: d.chunkIndex,
      payloadGzip: buf,
      byteSize: buf.length,
      eventCount: d.eventCount,
      hasFullSnapshot: d.hasFullSnapshot,
      firstTimestampMs: d.firstTimestampMs,
      lastTimestampMs: d.lastTimestampMs,
    })
    .onConflictDoNothing()
    .returning({ id: replayChunks.id });

  if (inserted.length > 0) {
    const now = new Date();
    const cutoff = new Date(now.getTime() - INACTIVITY_TIMEOUT_MS);
    await db
      .update(sessions)
      .set({
        replayBytesTotal: sql`${sessions.replayBytesTotal} + ${buf.length}`,
        lastActivityAt: sql`CASE WHEN ${sessions.status} = 'in_progress' AND (${sessions.quotaSegment} IS NULL OR ${sessions.lastActivityAt} >= ${cutoff.toISOString()}::timestamptz) THEN ${now.toISOString()}::timestamptz ELSE ${sessions.lastActivityAt} END`,
      })
      .where(eq(sessions.id, session.id));
  } else {
    await refreshActivity(session.id);
  }

  return c.json({ ok: true });
});
