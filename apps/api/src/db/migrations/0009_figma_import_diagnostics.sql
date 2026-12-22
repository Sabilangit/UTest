ALTER TABLE "prototype_hotspots" ADD COLUMN IF NOT EXISTS "target_figma_node_id" varchar(120) DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prototype_hotspots_study_target_figma_idx" ON "prototype_hotspots" ("study_id", "target_figma_node_id") WHERE "target_screen_id" IS NULL AND "target_figma_node_id" <> '';
--> statement-breakpoint
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS "prototype_screens_study_figma_node_uidx"
    ON "prototype_screens" ("study_id", "figma_node_id")
    WHERE "figma_node_id" <> '';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'Skipped prototype_screens_study_figma_node_uidx because duplicate (study_id, figma_node_id) rows already exist';
END $$;
