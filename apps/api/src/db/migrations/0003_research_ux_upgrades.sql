ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "consent_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "consent_text" text DEFAULT 'Saya menyetujui aktivitas klik, navigasi, dan masukan saya direkam untuk keperluan evaluasi usability. Input sensitif seperti kata sandi disamarkan secara otomatis.' NOT NULL;
--> statement-breakpoint
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "device_policy" varchar(24) DEFAULT 'any' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "consent_accepted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "mission_results" ADD COLUMN IF NOT EXISTS "feedback_tags" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "study_issues" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "study_id" uuid NOT NULL,
  "mission_id" uuid,
  "title" varchar(200) NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "severity" smallint DEFAULT 2 NOT NULL,
  "status" varchar(24) DEFAULT 'open' NOT NULL,
  "tag" varchar(64) DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "replay_notes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "study_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "mission_id" uuid,
  "issue_id" uuid,
  "timestamp_ms" bigint NOT NULL,
  "note" text NOT NULL,
  "tag" varchar(64) DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "study_issues" ADD CONSTRAINT "study_issues_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "study_issues" ADD CONSTRAINT "study_issues_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "replay_notes" ADD CONSTRAINT "replay_notes_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "replay_notes" ADD CONSTRAINT "replay_notes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "replay_notes" ADD CONSTRAINT "replay_notes_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "replay_notes" ADD CONSTRAINT "replay_notes_issue_id_study_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."study_issues"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "study_issues_study_severity_idx" ON "study_issues" USING btree ("study_id", "severity");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "replay_notes_session_ts_idx" ON "replay_notes" USING btree ("session_id", "timestamp_ms");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "replay_notes_study_issue_idx" ON "replay_notes" USING btree ("study_id", "issue_id");
