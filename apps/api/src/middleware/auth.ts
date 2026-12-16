import type { MiddlewareHandler } from 'hono';
import { getAuthCookie, verifyAuthToken, type AuthJwtPayload } from '../services/auth.js';
import { apiError } from '../utils/api-error.js';

export type AuthVariables = {
  user: AuthJwtPayload;
};

export const requireAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const token = getAuthCookie(c);
  if (!token) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Silakan masuk terlebih dahulu.');
  }

  const payload = await verifyAuthToken(token);
  if (!payload) {
    return apiError(c, 401, 'UNAUTHORIZED', 'Sesi tidak valid atau telah berakhir.');
  }

  c.set('user', payload);
  await next();
};
