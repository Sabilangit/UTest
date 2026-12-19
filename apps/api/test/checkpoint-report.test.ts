import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { normalizeGuardrailConfig } from '@utest/shared';
import { app } from '../src/app.js';
import { db } from '../src/db/index.js';
import { missions, sessions } from '../src/db/schema.js';
import { auth, fixture, post } from './fixtures.js';

test('checkpoint results distinguish complete, missing, active and abandoned traces', async t => {
  const f = await fixture(t, 1, { enableSus: false });
  const missionId = f.tasks[0].id;
  await db.update(missions).set({ guardrailConfig: normalizeGuardrailConfig({
    checkpoints: [
      { id: 'A', label: 'Keranjang', type: 'url_contains', value: '/products' },
      { id: 'B', label: 'Konfirmasi', type: 'url_contains', value: '/order-confirmed' },
    ],
    checkpointOrder: 'strict',
  }) }).where(eq(missions.id, missionId));

  const run = async (ids: string[] | undefined, outcome?: 'success' | 'give_up', usedHint = false) => {
    const { sessionToken } = await (await f.start()).json();
    const { missions: config } = await (await app.request(`/api/public/runner/config?sessionToken=${sessionToken}`)).json();
    const now = Date.now();
    const trace = ids && {
      missionId, configVersion: config[0].configVersion, revision: 2, runnerReadyAtMs: now,
      reached: ids.map(checkpointId => ({ checkpointId, timestampMs: now })),
      ...(outcome ? { outcome, endedAtMs: now } : {}),
    };
    if (outcome) {
      assert.equal((await f.finish(sessionToken, 0, { status: outcome, trace, usedHint })).status, 200);
    } else if (trace) {
      assert.equal((await post('/api/public/sessions/mission-trace', { sessionToken, trace })).status, 200);
    }
    return sessionToken;
  };
  await run(['A', 'B'], 'success');
  await run(['A', 'B'], 'success', true);
  await run(['A'], 'give_up');
  const abandoned = await run(['A']);
  await db.update(sessions).set({ lastActivityAt: new Date(0) }).where(eq(sessions.sessionToken, abandoned));
  await run(undefined, 'success');
  await run(['A']);
  const cookie = await auth(f.user);
  const path = `/api/studies/${f.study.id}/missions/${missionId}/checkpoints`;
  const result = await app.request(path, { headers: { cookie } });
  assert.equal(result.status, 200);
  const report = await result.json();
  assert.deepEqual([report.ended, report.tracked, report.partial, report.missing, report.active], [5, 3, 1, 1, 1]);
  assert.deepEqual(report.steps.map((step: { reached: number }) => step.reached), [3, 2]);
  assert.equal(report.steps[0].stoppedAfter, 1);
  assert.equal(report.steps[0].partialReached, 1);
  const filtered = await (await app.request(path+'?viewport=mobile', { headers: { cookie } })).json();
  assert.equal(filtered.ended, 0);
});
