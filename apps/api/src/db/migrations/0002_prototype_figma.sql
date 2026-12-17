DO $$ BEGIN
  CREATE TYPE "public"."study_target_type" AS ENUM('web', 'prototype');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'screen_reached';
--> statement-breakpoint
ALTER TYPE "public"."mission_success_type" ADD VALUE IF NOT EXISTS 'hotspot_click';
--> statement-breakpoint
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "target_type" "study_target_type" DEFAULT 'web' NOT NULL;
--> statement-breakpoint
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "prototype_config" jsonb DEFAULT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "prototype_screens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "study_id" uuid NOT NULL,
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
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "prototype_hotspots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "study_id" uuid NOT NULL,
  "screen_id" uuid NOT NULL,
  "figma_node_id" varchar(120) DEFAULT '' NOT NULL,
  "label" varchar(160) DEFAULT '' NOT NULL,
  "x_pct" real NOT NULL,
  "y_pct" real NOT NULL,
  "w_pct" real NOT NULL,
  "h_pct" real NOT NULL,
  "action_type" varchar(24) DEFAULT 'navigate' NOT NULL,
  "target_screen_id" uuid,
  "transition_type" varchar(24) DEFAULT 'instant' NOT NULL,
  "overlay_position" varchar(24) DEFAULT 'center' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "prototype_screens" ADD CONSTRAINT "prototype_screens_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "prototype_hotspots" ADD CONSTRAINT "prototype_hotspots_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "prototype_hotspots" ADD CONSTRAINT "prototype_hotspots_screen_id_prototype_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."prototype_screens"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "prototype_hotspots" ADD CONSTRAINT "prototype_hotspots_target_screen_id_prototype_screens_id_fk" FOREIGN KEY ("target_screen_id") REFERENCES "public"."prototype_screens"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prototype_screens_study_order_idx" ON "prototype_screens" USING btree ("study_id", "order_index");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prototype_hotspots_study_screen_idx" ON "prototype_hotspots" USING btree ("study_id", "screen_id");
