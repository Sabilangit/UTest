import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { missionResults, sessions, studies } from '../src/db/schema.js';
import { recoverLegacySessions } from '../src/services/session-recovery.js';
import { fixture, post } from './fixtures.js';

test('legacy recovery is scoped, previewed without writes and idempotent', async t => {
  const f = await fixture(t, 2, { enableSus: false, maxRespondents: 1 });
  const { sessionToken } = await (await f.start()).json();
  await f.finish(sessionToken, 0);
  await f.finish(sessionToken, 1);
  await db.update(sessions).set({ status: 'in_progress', completedAt: null, currentMissionIndex: 2 })
    .where(eq(sessions.sessionToken, sessionToken));
  await db.update(missionResults).set({ endedAt: new Date('2026-12-18T12:00:00Z') });

  const before = new Date('2026-12-19T00:00:00Z');
  const preview = await recoverLegacySessions({ studyId: f.study.id, before });
  assert.equal(preview.candidates.length, 1);
  assert.equal((await f.state(sessionToken)).status, 'in_progress');
  assert.equal(preview.candidates[0].completedAt.toISOString(), '2026-12-18T12:00:00.000Z');

  const [first, second] = await Promise.all([
    recoverLegacySessions({ studyId: f.study.id, before, applySessionIds: [preview.candidates[0].sessionId] }),
    recoverLegacySessions({ studyId: f.study.id, before, applySessionIds: [preview.candidates[0].sessionId] }),
  ]);
  assert.equal(first.applied + second.applied, 1);
  assert.equal((await f.state(sessionToken)).status, 'completed');
  assert.equal((await db.select().from(studies).where(eq(studies.id, f.study.id)))[0].status, 'closed');
  assert.equal((await post(`/api/public/sessions/${sessionToken}/survey`, {})).status, 200);
});
