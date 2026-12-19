import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.js';
import { db } from '../src/db/index.js';
import { missions } from '../src/db/schema.js';
import { auth, fixture, post } from './fixtures.js';

test('preflight reflects latest preview evidence and rejects old configuration', async t => {
  const f = await fixture(t);
  const cookie = await auth(f.user);
  const base = `/api/studies/${f.study.id}`;
  const task = f.tasks[0];
  const check = async (expected: string) => {
    const response = await app.request(base + '/preflight', { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).missions[0].state, expected);
  };
  const preview = async () => {
    const { previewToken } = await (await post(base + '/preview', { missionId: task.id }, cookie)).json();
    const config = await (await app.request(`/api/public/runner/config?sessionToken=${previewToken}`)).json();
    return { sessionToken: previewToken, missionId: task.id, configVersion: config.missions[0].configVersion };
  };
  const first = await preview();
  const now = Date.now();
  const send = (extra: object) => post('/api/public/sessions/mission-trace', {
    sessionToken: first.sessionToken,
    trace: { missionId: first.missionId, configVersion: first.configVersion, revision: 1,
      runnerReadyAtMs: now, reached: [], previewPath: '/products', ...extra },
  });
  await check('untested');
  assert.equal((await send({})).status, 200);
  await check('ready');
  assert.equal((await send({ revision: 2, outcome: 'success', endedAtMs: now })).status, 200);
  assert.equal((await send({})).status, 200);
  await check('passed');
  await db.update(missions).set({ successValue: '/different' }).where(eq(missions.id, task.id));
  await check('stale');
  assert.equal((await send({ revision: 3 })).status, 409);
  await preview();
  await check('untested');
  const outsider = await fixture(t);
  assert.equal((await app.request(base + '/preflight', {
    headers: { cookie: await auth(outsider.user) },
  })).status, 403);
  const reports = await app.request(base + '/sessions', { headers: { cookie } });
  assert.deepEqual((await reports.json()).sessions, []);
});
