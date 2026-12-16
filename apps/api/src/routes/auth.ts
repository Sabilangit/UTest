import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { loginSchema, registerSchema } from '@utest/shared';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { clearAuthCookie, setAuthCookie, signAuthToken } from '../services/auth.js';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { apiError } from '../utils/api-error.js';

export const authRoutes = new Hono<{ Variables: AuthVariables }>();

authRoutes.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Data registrasi tidak valid.', {
      issues: parsed.error.flatten(),
    });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) {
    return apiError(c, 409, 'CONFLICT', 'Email sudah terdaftar.');
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const [created] = await db
    .insert(users)
    .values({
      email,
      passwordHash,
      name: parsed.data.name.trim(),
    })
    .returning({
      id: users.id,
      email: users.email,
      name: users.name,
      createdAt: users.createdAt,
    });

  const token = await signAuthToken({
    sub: created.id,
    email: created.email,
    name: created.name,
  });
  setAuthCookie(c, token);

  return c.json({ user: created }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(c, 400, 'VALIDATION_ERROR', 'Email dan password wajib diisi.', {
      issues: parsed.error.flatten(),
    });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (!user) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Email atau password salah.');
  }

  const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!ok) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Email atau password salah.');
  }

  const token = await signAuthToken({
    sub: user.id,
    email: user.email,
    name: user.name,
  });
  setAuthCookie(c, token);

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      createdAt: user.createdAt,
    },
  });
});

authRoutes.post('/logout', (c) => {
  clearAuthCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const authUser = c.get('user');
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, authUser.sub));

  if (!user) {
    clearAuthCookie(c);
    return apiError(c, 401, 'UNAUTHORIZED', 'Akun tidak ditemukan.');
  }

  return c.json({ user });
});
