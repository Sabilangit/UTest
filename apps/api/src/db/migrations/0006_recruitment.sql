ALTER TABLE studies ADD COLUMN screening_rules jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN invite_source varchar(16);
