-- Field-ready polish: project/folder grouping, archive flag, and optional 1-response-per-device guard
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "project_name" varchar(120) DEFAULT '' NOT NULL;
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "is_archived" boolean DEFAULT false NOT NULL;
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "one_response_per_device" boolean DEFAULT false NOT NULL;
