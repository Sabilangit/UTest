-- Full Figma prototype interactions: screenKind (screen/variant/layer), screenMeta, hotspot zIndex, triggers, action payloads
ALTER TABLE "prototype_screens" ADD COLUMN IF NOT EXISTS "screen_kind" varchar(24) DEFAULT 'screen' NOT NULL;
--> statement-breakpoint
ALTER TABLE "prototype_screens" ADD COLUMN IF NOT EXISTS "screen_meta" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "z_index" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "trigger_type" varchar(32) DEFAULT 'on_click' NOT NULL;
--> statement-breakpoint
ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "trigger_config" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "action_payload" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prototype_hotspots_screen_z_idx" ON "prototype_hotspots" ("screen_id", "z_index");
