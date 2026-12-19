import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.js';
import { db } from '../src/db/index.js';
import { missions, prototypeHotspots, prototypeScreens } from '../src/db/schema.js';
import { auth, fixture, post } from './fixtures.js';

test('duplicating a prototype maps its mission and hotspot to the cloned screens', async t => {
  const f = await fixture(t, 1, { targetType: 'prototype', enableSus: false });
  const frames = await db.insert(prototypeScreens).values(['Start', 'Done', 'Alternate'].map((name, i) => ({
    studyId: f.study.id, name, orderIndex: i + 1, imageBytes: Buffer.from('fixture'), width: 390, height: 844,
  }))).returning();
  const [main] = await db.insert(prototypeHotspots).values([
    { screenId: frames[0].id, targetScreenId: frames[1].id, label: 'Next' },
    { screenId: frames[0].id, targetScreenId: frames[2].id, label: 'Alternate' },
    { screenId: frames[2].id, targetScreenId: null, label: 'Back', actionType: 'back' },
  ].map(hotspot => ({
    ...hotspot, studyId: f.study.id, xPct: 10, yPct: 10, wPct: 15, hPct: 15,
  }))).returning();
  await db.update(missions).set({
    startUrl: frames[0].id, successType: 'hotspot_click', successValue: main.id,
  }).where(eq(missions.id, f.tasks[0].id));

  const response = await post(`/api/studies/${f.study.id}/duplicate`, {}, await auth(f.user));
  assert.equal(response.status, 201);
  const { study } = await response.json();
  const [task] = await db.select().from(missions).where(eq(missions.studyId, study.id));
  const cloned = await db.select().from(prototypeScreens).where(eq(prototypeScreens.studyId, study.id));
  const hotspots = await db.select().from(prototypeHotspots).where(eq(prototypeHotspots.studyId, study.id));
  const newStart = cloned.find(frame => frame.name === 'Start');
  const newDone = cloned.find(frame => frame.name === 'Done');
  assert.ok(newStart && newDone);
  assert.notEqual(newStart.id, frames[0].id);
  assert.equal(task.startUrl, newStart.id);
  const next = hotspots.find(hotspot => hotspot.id === task.successValue);
  assert.equal(next?.screenId, newStart.id);
  assert.equal(next?.targetScreenId, newDone.id);
  assert.ok(hotspots.some(hotspot => hotspot.actionType === 'back'));

  const { sessionToken } = await (await f.start()).json();
  const configResponse = await app.request(`/api/public/prototype/config?sessionToken=${sessionToken}`);
  assert.equal(configResponse.status, 200);
  const config = await configResponse.json();
  assert.equal(new URL(config.returnUrl).pathname, `/t/${f.study.shortCode}/thanks`);
  assert.equal((await f.finish(sessionToken)).status, 200);
  assert.equal((await f.state(sessionToken)).status, 'completed');
});
