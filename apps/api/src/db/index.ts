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

let missionEnumReady: Promise<void> | null = null;

/**
 * Runtime safeguard to ensure new mission_success_type enum values exist even
 * before a manual migration run (idempotent, cached once per process).
 */
export function ensureMissionEnumValues(): Promise<void> {
  if (!missionEnumReady) {
    missionEnumReady = (async () => {
      try {
        await pool.query(
          `ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'text_visible'`,
        );
        await pool.query(
          `ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'click_text'`,
        );
      } catch {
        // Ignore if already present or DB user lacks ALTER TYPE privilege
      }
    })();
  }
  return missionEnumReady;
}
