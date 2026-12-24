import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStudySchema, updateStudySchema } from '@utest/shared';
import { app } from '../app.js';
import { AUTH_COOKIE_NAME, signAuthToken, verifyAuthToken } from '../services/auth.js';

describe('Auth JWT & Cookie Security', () => {
  it('signs and verifies auth tokens accurately and rejects tampered tokens', async () => {
    const token = await signAuthToken({
      sub: '11111111-1111-4111-8111-111111111111',
      email: 'researcher@utest.dev',
      name: 'Sabila',
    });

    const verified = await verifyAuthToken(token);
    assert.deepEqual(verified, {
      sub: '11111111-1111-4111-8111-111111111111',
      email: 'researcher@utest.dev',
      name: 'Sabila',
    });

    // Tamper signature
    const tampered = `${token.slice(0, -4)}XXXX`;
    assert.equal(await verifyAuthToken(tampered), null);
    assert.equal(await verifyAuthToken('not-a-jwt'), null);
  });

  it('clears auth cookie with HttpOnly and SameSite=Lax on logout', async () => {
    const res = await app.request('/api/auth/logout', { method: 'POST' });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    assert.match(setCookie, new RegExp(`${AUTH_COOKIE_NAME}=`));
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
  });
});

describe('Protected Route Authentication Guards', () => {
  const protectedEndpoints: { method: string; path: string }[] = [
    { method: 'GET', path: '/api/auth/me' },
    { method: 'GET', path: '/api/studies' },
    { method: 'POST', path: '/api/studies' },
    { method: 'GET', path: '/api/studies/11111111-1111-4111-8111-111111111111/analytics-bundle' },
    { method: 'GET', path: '/api/studies/11111111-1111-4111-8111-111111111111/heatmap' },
    { method: 'GET', path: '/api/studies/11111111-1111-4111-8111-111111111111/paths' },
    { method: 'GET', path: '/api/studies/11111111-1111-4111-8111-111111111111/export.csv' },
    { method: 'GET', path: '/api/studies/combined/summary' },
  ];

  for (const ep of protectedEndpoints) {
    it(`rejects unauthenticated ${ep.method} ${ep.path} with 401 UNAUTHORIZED`, async () => {
      const res = await app.request(ep.path, { method: ep.method });
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error?: { code?: string } };
      assert.equal(body.error?.code, 'UNAUTHORIZED');
    });
  }

  it('rejects invalid JWT cookie with 401 UNAUTHORIZED', async () => {
    const res = await app.request('/api/studies', {
      headers: { Cookie: `${AUTH_COOKIE_NAME}=invalid.jwt.token` },
    });
    assert.equal(res.status, 401);
  });
});

describe('API Request Validation Contracts', () => {
  it('rejects malformed registration & login payloads with 400 VALIDATION_ERROR', async () => {
    const badReg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: '123', name: '' }),
    });
    assert.equal(badReg.status, 400);
    const regJson = (await badReg.json()) as { error?: { code?: string } };
    assert.equal(regJson.error?.code, 'VALIDATION_ERROR');

    const badLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bad', password: '' }),
    });
    assert.equal(badLogin.status, 400);
  });

  it('rejects non-UUID studyId on /api/public/verify and bad picker payload', async () => {
    const badVerify = await app.request('/api/public/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studyId: 'not-a-uuid' }),
    });
    assert.equal(badVerify.status, 400);

    const badPicker = await app.request('/api/public/picker/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pickerToken: '', pageUrl: '' }),
    });
    assert.equal(badPicker.status, 400);
  });

  it('validates authenticated POST /api/studies payload (rejects invalid web baseUrl)', async () => {
    const token = await signAuthToken({
      sub: '22222222-2222-4222-8222-222222222222',
      email: 'qa@utest.dev',
      name: 'QA User',
    });

    const res = await app.request('/api/studies', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${AUTH_COOKIE_NAME}=${token}`,
      },
      body: JSON.stringify({
        title: 'Studi Validasi',
        targetType: 'web',
        baseUrl: 'bukan-url',
      }),
    });
    assert.equal(res.status, 400);
    const json = (await res.json()) as { error?: { code?: string } };
    assert.equal(json.error?.code, 'VALIDATION_ERROR');
  });

  it('accepts enableWarmup boolean in updateStudySchema', () => {
    const parsedTrue = updateStudySchema.safeParse({ enableWarmup: true });
    assert.equal(parsedTrue.success, true);
    assert.equal(parsedTrue.data?.enableWarmup, true);

    const parsedInvalid = updateStudySchema.safeParse({ enableWarmup: 'yes' });
    assert.equal(parsedInvalid.success, false);
  });

  it('validates projectName, isArchived, and oneResponsePerDevice fields', () => {
    const createOk = createStudySchema.safeParse({
      title: 'Studi Checkout',
      targetType: 'web',
      baseUrl: 'https://example.com',
      projectName: 'Redesign Q2',
    });
    assert.equal(createOk.success, true);
    assert.equal(createOk.data?.projectName, 'Redesign Q2');

    const createTooLong = createStudySchema.safeParse({
      title: 'Studi Checkout',
      targetType: 'web',
      baseUrl: 'https://example.com',
      projectName: 'X'.repeat(121),
    });
    assert.equal(createTooLong.success, false);

    const updateOk = updateStudySchema.safeParse({
      projectName: 'Checkout Sprint 4',
      isArchived: true,
      oneResponsePerDevice: true,
    });
    assert.equal(updateOk.success, true);
    assert.equal(updateOk.data?.projectName, 'Checkout Sprint 4');
    assert.equal(updateOk.data?.isArchived, true);
    assert.equal(updateOk.data?.oneResponsePerDevice, true);

    const updateBad = updateStudySchema.safeParse({
      isArchived: 'true',
      oneResponsePerDevice: 1,
    });
    assert.equal(updateBad.success, false);
  });
});

describe('Figma Plugin Prototype Sync CORS', () => {
  it('allows Origin: null preflight with Authorization and Private Network Access headers', async () => {
    const res = await app.request('/api/public/prototype/sync/init', {
      method: 'OPTIONS',
      headers: {
        Origin: 'null',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, authorization',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.match(res.headers.get('access-control-allow-methods') ?? '', /POST/);
    assert.match(res.headers.get('access-control-allow-headers') ?? '', /Authorization/i);
    assert.match(res.headers.get('access-control-allow-headers') ?? '', /Content-Type/i);
    assert.equal(res.headers.get('access-control-allow-private-network'), 'true');
  });

  it('includes Access-Control-Allow-Origin: * on POST /sync/init responses from Origin: null', async () => {
    const res = await app.request('/api/public/prototype/sync/init', {
      method: 'POST',
      headers: {
        Origin: 'null',
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid-token',
      },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  });
});
