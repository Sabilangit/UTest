import { randomUUID } from 'node:crypto';
import { after, type TestContext } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.js';
import { db, pool } from '../src/db/index.js';
import { missions, sessions, studies, users } from '../src/db/schema.js';

if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL ||
    !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Use NODE_ENV=test and a dedicated database with a name ending in _test.');
}
after(() => pool.end());

export function post(path: string, body: unknown, cookie?: string) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

export async function fixture(t: TestContext, count = 1, config: Partial<typeof studies.$inferInsert> = {}) {
  const slug = randomUUID().slice(0, 12);
  const [user] = await db.insert(users).values({
    email: `${slug}@test.local`, passwordHash: 'unused', name: 'Test',
  }).returning();
  t.after(() => db.delete(users).where(eq(users.id, user.id)));
  const [study] = await db.insert(studies).values({
    userId: user.id, shortCode: slug, title: 'Study', baseUrl: 'http://localhost:5500',
    targetOrigin: 'http://localhost:5500', status: 'active', ...config,
  }).returning();
  const tasks = await db.insert(missions).values(Array.from({ length: count }, (_, i) => ({
    studyId: study.id, orderIndex: i + 1, title: `Task ${i + 1}`,
    startUrl: '/products', instruction: 'Checkout', successValue: '/order-confirmed',
  }))).returning();
  const start = (extra = {}) => post('/api/public/sessions', { shortCode: slug, ...extra });
  const state = async (token: string) => (await db.select().from(sessions)
    .where(eq(sessions.sessionToken, token)))[0];
  const finish = (token: string, index = 0, extra = {}) => post('/api/public/sessions/mission-state', {
    sessionToken: token, missionId: tasks[index].id, status: 'success', durationMs: 500, clickCount: 1, ...extra,
  });
  return { study, user, tasks, start, state, finish };
}

export async function auth(user: typeof users.$inferSelect) {
  const { signAuthToken, AUTH_COOKIE_NAME } = await import('../src/services/auth.js');
  return `${AUTH_COOKIE_NAME}=${await signAuthToken({ sub: user.id, email: user.email, name: user.name })}`;
}
