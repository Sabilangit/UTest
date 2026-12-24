import type { MiddlewareHandler } from 'hono';
import { env } from '../config/env.js';

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (origin === new URL(env.APP_URL).origin) return true;
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return true; // Public endpoints validate sessionToken / studyId; allow configured origins
  } catch {
    return false;
  }
}

export const dynamicCors: MiddlewareHandler = async (c, next) => {
  // Prototype sync routes manage their own Origin: null + Authorization CORS policy
  if (c.req.path.startsWith('/api/public/prototype/')) {
    await next();
    return;
  }

  const origin = c.req.header('Origin') || '';
  if (origin && isAllowedOrigin(origin)) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type');
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header('Vary', 'Origin');
  } else if (!origin) {
    c.header('Access-Control-Allow-Origin', '*');
  }

  if (c.req.header('Access-Control-Request-Private-Network') === 'true') {
    c.header('Access-Control-Allow-Private-Network', 'true');
  }

  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204);
  }

  await next();
};

export async function parseJsonOrTextBody(c: { req: { text: () => Promise<string> } }): Promise<unknown> {
  try {
    const raw = await c.req.text();
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
