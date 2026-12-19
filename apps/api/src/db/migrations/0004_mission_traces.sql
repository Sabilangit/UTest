ALTER TABLE sessions ADD COLUMN preview_mission_versions jsonb;
--> statement-breakpoint
CREATE TABLE mission_traces (
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  mission_id uuid NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  trace jsonb NOT NULL,
  PRIMARY KEY (session_id, mission_id)
);
--> statement-breakpoint
CREATE INDEX mission_traces_mission_idx ON mission_traces(mission_id);
