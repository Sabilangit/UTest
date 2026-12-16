import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config/env.js';
import * as schema from './schema.js';

const { Pool } = pg;

export function buildPoolConfig(databaseUrl: string): pg.PoolConfig {
  const config: pg.PoolConfig = {
    connectionString: databaseUrl,
  };

  if (process.env.VERCEL === '1') {
    config.max = 3;
    config.idleTimeoutMillis = 10_000;
    config.connectionTimeoutMillis = 10_000;
  }

  try {
    const parsed = new URL(databaseUrl);
    const host = parsed.hostname.toLowerCase();
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === 'postgres';
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();

    if (
      !isLocalHost &&
      sslMode !== 'disable' &&
      sslMode !== 'verify-full' &&
      sslMode !== 'verify-ca'
    ) {
      if (sslMode === 'require') {
        parsed.searchParams.delete('sslmode');
        config.connectionString = parsed.toString();
      }
      config.ssl = { rejectUnauthorized: false };
    }
  } catch {
    // Keep original connectionString if URL parsing fails
  }

  return config;
}

export const pool = new Pool(buildPoolConfig(env.DATABASE_URL));

export const db = drizzle(pool, { schema });

export async function checkDbConnection(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
