import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { missionResults } from '../src/db/schema.js';
import { fixture, post } from './fixtures.js';

test('concurrent retries advance once and conflicting results are rejected', async t => {
  const f = await fixture(t, 3);
  const { sessionToken } = await (await f.start()).json();
  const responses = await Promise.all([f.finish(sessionToken), f.finish(sessionToken)]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  const session = await f.state(sessionToken);
  assert.equal(session.currentMissionIndex, 1);
  assert.equal((await db.select().from(missionResults).where(eq(missionResults.sessionId, session.id))).length, 2);
  assert.equal((await f.finish(sessionToken, 0, { status: 'give_up' })).status, 409);
});

test('a saved hint survives finalization and delayed hints are recorded', async t => {
  const f = await fixture(t, 2);
  const { sessionToken } = await (await f.start()).json();
  const hint = (index: number, source: string) => post('/api/public/sessions/mission-hint', {
    missionId: f.tasks[index].id, sessionToken, source, timestampMs: Date.now(),
  });
  await hint(0, 'auto_friction');
  await f.finish(sessionToken);
  await f.finish(sessionToken, 1);
  await hint(1, 'manual');
  const session = await f.state(sessionToken);
  const results = await db.select().from(missionResults).where(eq(missionResults.sessionId, session.id));
  assert.equal(results.find(r => r.missionId === f.tasks[0].id)?.hintSource, 'auto_friction');
  assert.equal(results.find(r => r.missionId === f.tasks[1].id)?.hintSource, 'manual');
});
