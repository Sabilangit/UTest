import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.js';
import { db } from '../src/db/index.js';
import { missions, studies, studyIssues } from '../src/db/schema.js';
import { auth, fixture, post } from './fixtures.js';

test('retest is idempotent, follows task IDs and detects changed conditions', async t => {
  const f = await fixture(t, 2, { enableSus: false });
  const [issue] = await db.insert(studyIssues).values({
    studyId: f.study.id, missionId: f.tasks[0].id, title: 'Konfirmasi tidak terlihat',
  }).returning();
  const initial = await (await f.start()).json();
  await f.finish(initial.sessionToken);
  const cookie = await auth(f.user);
  const path = `/api/studies/${f.study.id}/issues/${issue.id}/retests`;
  const body = { missionId: f.tasks[0].id, requestId: randomUUID() };
  const response = await post(path, body, cookie);
  assert.equal(response.status, 201);
  const linked = await response.json();
  assert.deepEqual(await (await post(path, body, cookie)).json(), linked);
  assert.notEqual(linked.missionId, f.tasks[0].id);
  const tasks = await db.select().from(missions).where(eq(missions.studyId, linked.studyId));
  assert.equal(tasks.length, 2);

  const compare = async () => {
    const report = await app.request(`/api/studies/${linked.studyId}/retest`, { headers: { cookie } });
    assert.equal(report.status, 200);
    return report.json();
  };
  assert.equal((await compare()).before.unassisted, 1);
  assert.equal((await compare()).after.ended, 0);
  for (const id of [f.study.id, linked.studyId]) {
    await db.update(studies).set({ devicePolicy: 'mobile_only' }).where(eq(studies.id, id));
  }
  assert.equal((await compare()).comparable, false);
  for (const id of [f.study.id, linked.studyId]) {
    await db.update(studies).set({ devicePolicy: 'any' }).where(eq(studies.id, id));
  }
  await db.update(missions).set({ orderIndex: 3 }).where(eq(missions.id, linked.missionId));
  assert.equal((await compare()).targetMissionId, linked.missionId);
  await db.update(missions).set({ successValue: '/different' }).where(eq(missions.id, linked.missionId));
  assert.equal((await compare()).comparable, false);
  await db.delete(missions).where(eq(missions.id, linked.missionId));
  assert.equal((await compare()).available, false);
});
