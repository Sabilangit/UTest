import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
if (process.env.VERCEL !== '1') {
  // Load root .env if present (single-container or local workspace dev)
  dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
  dotenv.config();
}

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const inferredAppUrl =
  process.env.APP_URL?.trim() ||
  (vercelHost ? `https://${vercelHost}` : 'http://localhost:4000');
const inferredNodeEnv =
  process.env.NODE_ENV || (process.env.VERCEL === '1' ? 'production' : 'development');

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_URL: z.string().url().default('http://localhost:4000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  MAX_REPLAY_BYTES_PER_SESSION: z.coerce.number().int().positive().default(5242880),
});

export const env = envSchema.parse({
  ...process.env,
  NODE_ENV: inferredNodeEnv,
  APP_URL: inferredAppUrl,
});
export const isCookieSecure = env.APP_URL.startsWith('https://');
