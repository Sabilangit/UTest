ALTER TABLE studies ADD COLUMN segment_quota jsonb;
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN quota_segment varchar(120);
--> statement-breakpoint
CREATE INDEX sessions_study_segment_status_idx ON sessions(study_id, quota_segment, status) WHERE is_preview = false;
