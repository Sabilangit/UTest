import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.js';
import { db } from '../src/db/index.js';
import { sessions, studies } from '../src/db/schema.js';
import { auth, fixture, post } from './fixtures.js';

test('segment reservations serialize, expire and close upon completion', async t => {
  const f = await fixture(t, 1, { status: 'draft', enableSus: true, profileFields: [
    { id: 'role', label: 'Peran', required: true, fieldType: 'select', options: ['A', 'B'] },
  ] });
  const cookie = await auth(f.user);
  const base = `/api/studies/${f.study.id}`;
  const patch = (path: string, body: object) => app.request(base + path, {
    method: 'PATCH', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await patch('', { segmentQuota: { fieldId: 'role', limits: { A: 1, B: 1 } } })).status, 200);
  assert.equal((await patch('/status', { status: 'active' })).status, 200);

  const start = (role: string) => f.start({ participantProfile: { role } });
  const attempts = await Promise.all([start('A'), start('A')]);
  assert.deepEqual(attempts.map(res => res.status).sort(), [201, 403]);
  assert.equal((await attempts.find(res => res.status === 403)!.json()).error.code, 'SEGMENT_FULL');
  const [winner] = attempts.filter(res => res.status === 201);
  const oldToken = (await winner.json()).sessionToken;
  await f.finish(oldToken);
  await db.update(sessions).set({ lastActivityAt: new Date(0) }).where(eq(sessions.sessionToken, oldToken));
  const delayedNote = await post('/api/public/sessions/pin-note', {
    sessionToken: oldToken, missionId: f.tasks[0].id, note: 'Late', timestampMs: Date.now(),
  });
  assert.equal(delayedNote.status, 409);
  const replacement = await start('A');
  assert.equal(replacement.status, 201);
  const tokenA = (await replacement.json()).sessionToken;
  assert.equal((await f.state(oldToken)).status, 'abandoned');
  const submit = (token: string) => post(`/api/public/sessions/${token}/survey`, { susAnswers: Array(10).fill(4) });
  assert.equal((await submit(oldToken)).status, 409);
  const tokenB = (await (await start('B')).json()).sessionToken;
  const read = async () => (await (await app.request(base+'/analytics', { headers: { cookie } })).json()).analytics.segmentQuotas;
  assert.deepEqual((await read()).map((row: { active: number }) => row.active), [1, 1]);
  await f.finish(tokenA);
  await f.finish(tokenB);
  await submit(tokenA);
  assert.equal((await db.select().from(studies).where(eq(studies.id, f.study.id)))[0].status, 'active');
  await submit(tokenB);
  assert.equal((await db.select().from(studies).where(eq(studies.id, f.study.id)))[0].status, 'closed');
  assert.deepEqual((await read()).map((row: { completed: number; remaining: number }) => [row.completed, row.remaining]),
    [[1, 0], [1, 0]]);
});
