-- Report upgrades: persisted report metadata & public shareable report links
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_meta" jsonb DEFAULT NULL;
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_token" varchar(64);
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_pin_hash" text;
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "report_share_config" jsonb DEFAULT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "studies_report_share_token_uidx"
  ON "studies" ("report_share_token")
  WHERE "report_share_token" IS NOT NULL;
