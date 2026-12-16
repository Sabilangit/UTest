import { SignJWT, jwtVerify } from 'jose';
import type { Context } from 'hono';
import { setCookie, deleteCookie, getCookie } from 'hono/cookie';
import { env, isCookieSecure } from '../config/env.js';

export const AUTH_COOKIE_NAME = 'utest_auth';
const SECRET_KEY = new TextEncoder().encode(env.JWT_SECRET);

export interface AuthJwtPayload {
  sub: string;
  email: string;
  name: string;
}

export async function signAuthToken(payload: AuthJwtPayload): Promise<string> {
  return new SignJWT({ email: payload.email, name: payload.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(SECRET_KEY);
}

export async function verifyAuthToken(token: string): Promise<AuthJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET_KEY);
    if (!payload.sub || typeof payload.email !== 'string' || typeof payload.name !== 'string') {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
    };
  } catch {
    return null;
  }
}

export function setAuthCookie(c: Context, token: string) {
  setCookie(c, AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 604800,
    secure: isCookieSecure,
  });
}

export function clearAuthCookie(c: Context) {
  deleteCookie(c, AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: isCookieSecure,
  });
}

export function getAuthCookie(c: Context): string | undefined {
  return getCookie(c, AUTH_COOKIE_NAME);
}
