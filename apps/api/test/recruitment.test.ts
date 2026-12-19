import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from '../src/app.js';
import { auth, fixture } from './fixtures.js';

test('screening precedes numbering and analytics attributes accepted invitations', async t => {
  const f = await fixture(t, 1, { enableSus: false, profileFields: [
    { id: 'role', label: 'Peran', fieldType: 'select', required: true, options: ['Pembeli', 'Admin'] },
  ] });
  const cookie = await auth(f.user);
  const path = `/api/studies/${f.study.id}`;
  const patch = (data: object) => app.request(path, {
    method: 'PATCH', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  assert.equal((await patch({ screeningRules: [{ fieldId: 'role', acceptedValues: ['Pembeli'] }] })).status, 200);
  assert.equal((await patch({ profileFields: [] })).status, 400);
  assert.equal((await f.start()).status, 400);
  assert.equal((await f.start({ participantProfile: { role: 'Unknown' } })).status, 400);
  const rejected = await f.start({ participantProfile: { role: 'Admin' }, inviteSource: 'qr' });
  assert.equal(rejected.status, 403);
  assert.equal((await rejected.json()).error.code, 'SCREENED_OUT');

  const response = await f.start({ participantProfile: { role: 'Pembeli' }, inviteSource: 'whatsapp' });
  assert.equal(response.status, 201);
  const { sessionToken, redirectUrl } = await response.json();
  assert.equal(new URL(redirectUrl).searchParams.has('src'), false);
  assert.equal((await f.state(sessionToken)).participantSeq, 1);
  await f.finish(sessionToken);
  await f.start({ participantProfile: { role: 'Pembeli' }, inviteSource: 'qr' });
  await f.start({ participantProfile: { role: 'Pembeli' }, inviteSource: 'unrecognized' });

  const publicStudy = await (await app.request(`/api/public/studies/${f.study.shortCode}`)).json();
  assert.equal('screeningRules' in publicStudy.study, false);
  const report = await (await app.request(path + '/analytics', { headers: { cookie } })).json();
  assert.deepEqual(report.analytics.inviteSources, [
    { source: 'direct', started: 1, completed: 0 },
    { source: 'whatsapp', started: 1, completed: 1 },
    { source: 'qr', started: 1, completed: 0 },
    { source: 'unknown', started: 0, completed: 0 },
  ]);
});
