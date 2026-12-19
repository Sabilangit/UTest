import { Hono } from 'hono';
import { and, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { ingestClicksSchema, ingestReplaySchema } from '@utest/shared';
import { db } from '../db/index.js';
import { clickEvents, replayChunks, sessions } from '../db/schema.js';
import { env } from '../config/env.js';
import { dynamicCors, parseJsonOrTextBody } from '../middleware/dynamic-cors.js';
import { INACTIVITY_TIMEOUT_MS } from '../services/dropoff-resolver.js';
import { apiError } from '../utils/api-error.js';

export const ingestRoutes = new Hono();

async function refreshActivity(sessionId: string) {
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
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, sessionToken));

  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  await refreshActivity(session.id);

  if (session.isPreview) {
    return c.json({ ok: true });
  }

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
    .select()
    .from(sessions)
    .where(eq(sessions.sessionToken, d.sessionToken));

  if (!session) {
    return apiError(c, 404, 'NOT_FOUND', 'Sesi tidak ditemukan.');
  }

  await refreshActivity(session.id);

  if (session.isPreview) {
    return c.json({ ok: true });
  }

  const buf = Buffer.from(d.payloadGzipBase64, 'base64');
  if (session.replayBytesTotal + buf.length > env.MAX_REPLAY_BYTES_PER_SESSION) {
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
    await db
      .update(sessions)
      .set({
        replayBytesTotal: sql`${sessions.replayBytesTotal} + ${buf.length}`,
      })
      .where(eq(sessions.id, session.id));
  }

  return c.json({ ok: true });
});
