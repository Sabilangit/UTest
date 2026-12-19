CREATE TABLE study_retests (
  target_study_id uuid PRIMARY KEY REFERENCES studies(id) ON DELETE CASCADE,
  source_study_id uuid REFERENCES studies(id) ON DELETE SET NULL,
  issue_id uuid REFERENCES study_issues(id) ON DELETE SET NULL,
  source_mission_id uuid REFERENCES missions(id) ON DELETE SET NULL,
  target_mission_id uuid REFERENCES missions(id) ON DELETE SET NULL,
  request_id uuid NOT NULL,
  source_config_version varchar(64) NOT NULL,
  before_cutoff timestamptz NOT NULL,
  UNIQUE (source_study_id, request_id)
);
--> statement-breakpoint
CREATE INDEX study_retests_issue_idx ON study_retests(issue_id);
