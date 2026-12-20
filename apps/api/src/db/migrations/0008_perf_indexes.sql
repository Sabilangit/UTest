CREATE INDEX IF NOT EXISTS "studies_user_updated_idx" ON "studies" ("user_id", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_active_expiry_idx" ON "sessions" ("study_id", "last_activity_at") WHERE "is_preview" = false AND "status" = 'in_progress';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_preview_started_idx" ON "sessions" ("study_id", "started_at" DESC, "id" DESC) WHERE "is_preview" = true;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mission_results_mission_ended_idx" ON "mission_results" ("mission_id", "ended_at") WHERE "status" <> 'in_progress';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "click_events_session_friction_ts_idx" ON "click_events" ("session_id", "timestamp_ms") WHERE "is_wrong_click" = true OR "is_rage_click" = true;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "replay_chunks_session_ts_idx" ON "replay_chunks" ("session_id", "last_timestamp_ms", "first_timestamp_ms");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "survey_answers_question_idx" ON "survey_answers" ("question_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prototype_hotspots_screen_idx" ON "prototype_hotspots" ("screen_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prototype_hotspots_target_screen_idx" ON "prototype_hotspots" ("target_screen_id") WHERE "target_screen_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "study_issues_study_severity_created_idx" ON "study_issues" ("study_id", "severity" DESC, "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "replay_notes_study_ts_idx" ON "replay_notes" ("study_id", "timestamp_ms");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "replay_notes_issue_idx" ON "replay_notes" ("issue_id") WHERE "issue_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "study_retests_source_cutoff_idx" ON "study_retests" ("source_study_id", "before_cutoff" DESC);
