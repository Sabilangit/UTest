import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config/env.js';
import * as schema from './schema.js';

const { Pool } = pg;

export function buildPoolConfig(databaseUrl: string): pg.PoolConfig {
  const config: pg.PoolConfig = {
    connectionString: databaseUrl,
  };

  if (Boolean(process.env.VERCEL)) {
    config.max = 1;
    config.idleTimeoutMillis = 2_000;
    config.connectionTimeoutMillis = 10_000;
    config.allowExitOnIdle = true;
  } else {
    config.max = 15;
    config.idleTimeoutMillis = 30_000;
    config.connectionTimeoutMillis = 10_000;
    config.keepAlive = true;
    config.keepAliveInitialDelayMillis = 10_000;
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

pool.on('error', (err) => {
  console.error('Postgres pool error:', err);
});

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
        const { rows } = await pool.query<{ cnt: number }>(`
          SELECT COUNT(*)::int AS cnt
          FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = 'mission_success_type'
            AND e.enumlabel IN ('text_visible', 'click_text', 'screen_reached', 'hotspot_click')
        `);
        if (Number(rows[0]?.cnt ?? 0) >= 4) return;
      } catch {
        missionEnumReady = null;
        return;
      }

      try {
        await pool.query(
          `ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'text_visible'`,
        );
        await pool.query(
          `ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'click_text'`,
        );
        await pool.query(
          `ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'screen_reached'`,
        );
        await pool.query(
          `ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'hotspot_click'`,
        );
      } catch {
        // Ignore if already present or DB user lacks ALTER TYPE privilege
      }
    })();
  }
  return missionEnumReady;
}

let prototypeSchemaReady: Promise<void> | null = null;

/**
 * Runtime safeguard ensuring prototype tables/columns exist even before manual db:migrate.
 */
export function ensurePrototypeSchema(): Promise<void> {
  if (!prototypeSchemaReady) {
    prototypeSchemaReady = (async () => {
      try {
        const { rows } = await pool.query<{ ready: boolean }>(`
          SELECT (
            to_regclass('public.prototype_screens') IS NOT NULL
            AND to_regclass('public.prototype_hotspots') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'prototype_hotspots' AND column_name = 'target_figma_node_id'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'prototype_screens' AND column_name = 'screen_kind'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'prototype_hotspots' AND column_name = 'action_payload'
            )
          ) AS ready
        `);
        await ensureMissionEnumValues();
        if (Boolean(rows[0]?.ready)) return;
      } catch {
        prototypeSchemaReady = null;
        return;
      }

      try {
        await ensureMissionEnumValues();
        await pool.query(`
          DO $$ BEGIN
            CREATE TYPE "public"."study_target_type" AS ENUM('web', 'prototype');
          EXCEPTION WHEN duplicate_object THEN NULL;
          END $$;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "target_type" "study_target_type" DEFAULT 'web' NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "prototype_config" jsonb DEFAULT NULL;
          CREATE TABLE IF NOT EXISTS "prototype_screens" (
            "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "study_id" uuid NOT NULL REFERENCES "studies"("id") ON DELETE CASCADE,
            "figma_node_id" varchar(120) DEFAULT '' NOT NULL,
            "name" varchar(200) NOT NULL,
            "order_index" integer NOT NULL,
            "width" integer DEFAULT 390 NOT NULL,
            "height" integer DEFAULT 844 NOT NULL,
            "scroll_direction" varchar(16) DEFAULT 'none' NOT NULL,
            "fixed_top_px" integer DEFAULT 0 NOT NULL,
            "fixed_bottom_px" integer DEFAULT 0 NOT NULL,
            "image_bytes" bytea NOT NULL,
            "mime_type" varchar(64) DEFAULT 'image/png' NOT NULL,
            "created_at" timestamp with time zone DEFAULT now() NOT NULL,
            "updated_at" timestamp with time zone DEFAULT now() NOT NULL
          );
          CREATE TABLE IF NOT EXISTS "prototype_hotspots" (
            "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "study_id" uuid NOT NULL REFERENCES "studies"("id") ON DELETE CASCADE,
            "screen_id" uuid NOT NULL REFERENCES "prototype_screens"("id") ON DELETE CASCADE,
            "figma_node_id" varchar(120) DEFAULT '' NOT NULL,
            "label" varchar(160) DEFAULT '' NOT NULL,
            "x_pct" real NOT NULL,
            "y_pct" real NOT NULL,
            "w_pct" real NOT NULL,
            "h_pct" real NOT NULL,
            "action_type" varchar(24) DEFAULT 'navigate' NOT NULL,
            "target_screen_id" uuid REFERENCES "prototype_screens"("id") ON DELETE SET NULL,
            "target_figma_node_id" varchar(120) DEFAULT '' NOT NULL,
            "transition_type" varchar(24) DEFAULT 'instant' NOT NULL,
            "overlay_position" varchar(24) DEFAULT 'center' NOT NULL,
            "created_at" timestamp with time zone DEFAULT now() NOT NULL
          );
          ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "target_figma_node_id" varchar(120) DEFAULT '' NOT NULL;
          ALTER TABLE "prototype_screens" ADD COLUMN IF NOT EXISTS "screen_kind" varchar(24) DEFAULT 'screen' NOT NULL;
          ALTER TABLE "prototype_screens" ADD COLUMN IF NOT EXISTS "screen_meta" jsonb DEFAULT '{}'::jsonb NOT NULL;
          ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "z_index" integer DEFAULT 0 NOT NULL;
          ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "trigger_type" varchar(32) DEFAULT 'on_click' NOT NULL;
          ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "trigger_config" jsonb DEFAULT '{}'::jsonb NOT NULL;
          ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "action_payload" jsonb DEFAULT '{}'::jsonb NOT NULL;
          CREATE INDEX IF NOT EXISTS "prototype_screens_study_order_idx" ON "prototype_screens" ("study_id", "order_index");
          CREATE INDEX IF NOT EXISTS "prototype_hotspots_study_screen_idx" ON "prototype_hotspots" ("study_id", "screen_id");
          CREATE INDEX IF NOT EXISTS "prototype_hotspots_screen_z_idx" ON "prototype_hotspots" ("screen_id", "z_index");
          CREATE INDEX IF NOT EXISTS "prototype_hotspots_study_target_figma_idx" ON "prototype_hotspots" ("study_id", "target_figma_node_id") WHERE "target_screen_id" IS NULL AND "target_figma_node_id" <> '';
        `);
        await pool.query(`
          DO $$ BEGIN
            CREATE UNIQUE INDEX IF NOT EXISTS "prototype_screens_study_figma_node_uidx"
              ON "prototype_screens" ("study_id", "figma_node_id")
              WHERE "figma_node_id" <> '';
          EXCEPTION WHEN unique_violation THEN NULL;
          END $$;
        `);
      } catch {
        // Ignore if DB user lacks DDL privilege; migration SQL covers this
      }
    })();
  }
  return prototypeSchemaReady;
}

let researchUpgradeSchemaReady: Promise<void> | null = null;

/**
 * Runtime safeguard ensuring research/UX upgrade columns and tables exist even before manual db:migrate.
 */
export function ensureResearchUpgradeSchema(): Promise<void> {
  if (!researchUpgradeSchemaReady) {
    researchUpgradeSchemaReady = (async () => {
      try {
        const { rows } = await pool.query<{ ready: boolean }>(`
          SELECT (
            to_regclass('public.study_issues') IS NOT NULL
            AND to_regclass('public.replay_notes') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'consent_enabled'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'mission_results' AND column_name = 'feedback_tags'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'sessions' AND column_name = 'excluded_from_stats'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'study_issues' AND column_name = 'recommendation'
            )
          ) AS ready
        `);
        if (Boolean(rows[0]?.ready)) return;
      } catch {
        researchUpgradeSchemaReady = null;
        return;
      }

      try {
        await pool.query(`
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "consent_enabled" boolean DEFAULT false NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "consent_text" text DEFAULT 'Saya menyetujui aktivitas klik, navigasi, dan masukan saya direkam untuk keperluan evaluasi usability. Input sensitif seperti kata sandi disamarkan secara otomatis.' NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "device_policy" varchar(24) DEFAULT 'any' NOT NULL;
          ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "consent_accepted_at" timestamp with time zone;
          ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "excluded_from_stats" boolean DEFAULT false NOT NULL;
          ALTER TABLE "mission_results" ADD COLUMN IF NOT EXISTS "feedback_tags" jsonb DEFAULT '[]'::jsonb NOT NULL;
          CREATE TABLE IF NOT EXISTS "study_issues" (
            "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "study_id" uuid NOT NULL REFERENCES "studies"("id") ON DELETE CASCADE,
            "mission_id" uuid REFERENCES "missions"("id") ON DELETE SET NULL,
            "title" varchar(200) NOT NULL,
            "description" text DEFAULT '' NOT NULL,
            "recommendation" text DEFAULT '' NOT NULL,
            "severity" smallint DEFAULT 2 NOT NULL,
            "status" varchar(24) DEFAULT 'open' NOT NULL,
            "tag" varchar(64) DEFAULT '' NOT NULL,
            "created_at" timestamp with time zone DEFAULT now() NOT NULL,
            "updated_at" timestamp with time zone DEFAULT now() NOT NULL
          );
          ALTER TABLE "study_issues" ADD COLUMN IF NOT EXISTS "recommendation" text DEFAULT '' NOT NULL;
          CREATE TABLE IF NOT EXISTS "replay_notes" (
            "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
            "study_id" uuid NOT NULL REFERENCES "studies"("id") ON DELETE CASCADE,
            "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
            "mission_id" uuid REFERENCES "missions"("id") ON DELETE SET NULL,
            "issue_id" uuid REFERENCES "study_issues"("id") ON DELETE SET NULL,
            "timestamp_ms" bigint NOT NULL,
            "note" text NOT NULL,
            "tag" varchar(64) DEFAULT '' NOT NULL,
            "created_at" timestamp with time zone DEFAULT now() NOT NULL
          );
          CREATE INDEX IF NOT EXISTS "study_issues_study_severity_idx" ON "study_issues" ("study_id", "severity");
          CREATE INDEX IF NOT EXISTS "replay_notes_session_ts_idx" ON "replay_notes" ("session_id", "timestamp_ms");
          CREATE INDEX IF NOT EXISTS "replay_notes_study_issue_idx" ON "replay_notes" ("study_id", "issue_id");
        `);
      } catch {
        // Ignore if DB user lacks DDL privilege; migration SQL covers this
      }
    })();
  }
  return researchUpgradeSchemaReady.then(() => ensureReportUpgradeSchema());
}

let reportUpgradeSchemaReady: Promise<void> | null = null;

/**
 * Runtime safeguard ensuring report metadata & shareable report columns exist even before manual db:migrate.
 */
export function ensureReportUpgradeSchema(): Promise<void> {
  if (!reportUpgradeSchemaReady) {
    reportUpgradeSchemaReady = (async () => {
      try {
        const { rows } = await pool.query<{ ready: boolean }>(`
          SELECT (
            EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'report_meta'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'report_share_token'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'report_share_config'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'enable_warmup'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'project_name'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'is_archived'
            )
            AND EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'studies' AND column_name = 'one_response_per_device'
            )
          ) AS ready
        `);
        if (Boolean(rows[0]?.ready)) return;
      } catch {
        reportUpgradeSchemaReady = null;
        return;
      }

      try {
        await pool.query(`
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_meta" jsonb DEFAULT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_token" varchar(64);
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_enabled" boolean DEFAULT false NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_pin_hash" text;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_config" jsonb DEFAULT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "enable_warmup" boolean DEFAULT false NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "project_name" varchar(120) DEFAULT '' NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "is_archived" boolean DEFAULT false NOT NULL;
          ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "one_response_per_device" boolean DEFAULT false NOT NULL;
          CREATE UNIQUE INDEX IF NOT EXISTS "studies_report_share_token_uidx"
            ON "studies" ("report_share_token")
            WHERE "report_share_token" IS NOT NULL;
        `);
      } catch {
        // Ignore if DB user lacks DDL privilege; migration SQL covers this
      }
    })();
  }
  return reportUpgradeSchemaReady;
}
