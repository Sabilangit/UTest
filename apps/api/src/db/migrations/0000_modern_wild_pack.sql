CREATE TYPE "public"."hint_source" AS ENUM('none', 'manual', 'auto_strict_guard', 'auto_friction', 'auto_off_path');--> statement-breakpoint
CREATE TYPE "public"."mission_result_status" AS ENUM('in_progress', 'success', 'give_up', 'drop_off');--> statement-breakpoint
CREATE TYPE "public"."mission_success_type" AS ENUM('url_exact', 'url_contains', 'url_regex', 'element_click', 'element_visible', 'manual');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('in_progress', 'completed', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."snapshot_source" AS ENUM('rrweb_dom', 'manual_upload');--> statement-breakpoint
CREATE TYPE "public"."study_status" AS ENUM('draft', 'active', 'paused', 'closed');--> statement-breakpoint
CREATE TYPE "public"."survey_question_type" AS ENUM('scale_5', 'multiple_choice', 'open_text');--> statement-breakpoint
CREATE TYPE "public"."viewport_bucket" AS ENUM('desktop', 'tablet', 'mobile');--> statement-breakpoint
CREATE TABLE "click_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"study_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"mission_id" uuid,
	"page_url" varchar(512) NOT NULL,
	"viewport_bucket" "viewport_bucket" NOT NULL,
	"x_pct" real NOT NULL,
	"y_pct" real NOT NULL,
	"page_x" integer NOT NULL,
	"page_y" integer NOT NULL,
	"doc_w" integer NOT NULL,
	"doc_h" integer NOT NULL,
	"is_wrong_click" boolean DEFAULT false NOT NULL,
	"is_rage_click" boolean DEFAULT false NOT NULL,
	"is_dead_click" boolean DEFAULT false NOT NULL,
	"css_selector" varchar(255) DEFAULT '' NOT NULL,
	"element_tag" varchar(32) DEFAULT '' NOT NULL,
	"element_text" varchar(120) DEFAULT '' NOT NULL,
	"timestamp_ms" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"status" "mission_result_status" DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"duration_ms" integer,
	"click_count" integer DEFAULT 0 NOT NULL,
	"wrong_click_count" integer DEFAULT 0 NOT NULL,
	"off_path_count" integer DEFAULT 0 NOT NULL,
	"rage_click_count" integer DEFAULT 0 NOT NULL,
	"dead_click_count" integer DEFAULT 0 NOT NULL,
	"used_hint" boolean DEFAULT false NOT NULL,
	"hint_source" "hint_source" DEFAULT 'none' NOT NULL,
	"hint_used_at" timestamp with time zone,
	"seq_score" smallint,
	"feedback_text" text,
	"usability_issue" varchar(255) DEFAULT '' NOT NULL,
	"researcher_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "missions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"study_id" uuid NOT NULL,
	"order_index" integer NOT NULL,
	"title" varchar(200) NOT NULL,
	"context_text" text DEFAULT '' NOT NULL,
	"instruction" text NOT NULL,
	"hint_text" text DEFAULT '' NOT NULL,
	"guardrail_config" jsonb DEFAULT '{"strictGuardEnabled":false,"strictGuardMode":"block_list","blockedSelectors":[],"allowedSelectors":[],"strictGuardMessage":"Ups, bukan tombol ini. Coba lihat petunjuk.","smartFrictionEnabled":false,"triggerOnRageClick":true,"deadClickThreshold":2,"maxClicksBeforeHint":0,"offPathGuardEnabled":false,"allowedUrlPatterns":[]}'::jsonb NOT NULL,
	"start_url" text NOT NULL,
	"success_type" "mission_success_type" DEFAULT 'url_contains' NOT NULL,
	"success_value" text DEFAULT '' NOT NULL,
	"post_seq_enabled" boolean DEFAULT true NOT NULL,
	"post_seq_prompt" varchar(255) DEFAULT 'Seberapa mudah tugas ini?' NOT NULL,
	"post_text_enabled" boolean DEFAULT true NOT NULL,
	"post_text_prompt" varchar(255) DEFAULT 'Ada kendala atau saran?' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"study_id" uuid NOT NULL,
	"normalized_url" varchar(512) NOT NULL,
	"viewport_bucket" "viewport_bucket" NOT NULL,
	"source" "snapshot_source" NOT NULL,
	"payload_bytes" "bytea" NOT NULL,
	"mime_type" varchar(64) NOT NULL,
	"doc_w" integer NOT NULL,
	"doc_h" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "replay_chunks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"payload_gzip" "bytea" NOT NULL,
	"byte_size" integer NOT NULL,
	"event_count" integer NOT NULL,
	"has_full_snapshot" boolean DEFAULT false NOT NULL,
	"first_timestamp_ms" bigint NOT NULL,
	"last_timestamp_ms" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"study_id" uuid NOT NULL,
	"is_preview" boolean DEFAULT false NOT NULL,
	"participant_seq" integer,
	"participant_name" varchar(120) DEFAULT '' NOT NULL,
	"participant_profile" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"session_token" varchar(64) NOT NULL,
	"status" "session_status" DEFAULT 'in_progress' NOT NULL,
	"current_mission_index" integer DEFAULT 0 NOT NULL,
	"viewport_w" integer DEFAULT 1280 NOT NULL,
	"viewport_h" integer DEFAULT 720 NOT NULL,
	"viewport_bucket" "viewport_bucket" DEFAULT 'desktop' NOT NULL,
	"user_agent" text DEFAULT '' NOT NULL,
	"replay_bytes_total" integer DEFAULT 0 NOT NULL,
	"sus_answers" jsonb DEFAULT 'null'::jsonb,
	"sus_score" real,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "studies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"short_code" varchar(16) NOT NULL,
	"title" varchar(200) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"base_url" text NOT NULL,
	"target_origin" varchar(255) NOT NULL,
	"status" "study_status" DEFAULT 'draft' NOT NULL,
	"max_respondents" integer,
	"welcome_title" varchar(200) DEFAULT 'Selamat datang' NOT NULL,
	"welcome_message" text DEFAULT 'Selesaikan beberapa tugas singkat lalu isi kuesioner SUS di akhir.' NOT NULL,
	"collect_participant_name" boolean DEFAULT true NOT NULL,
	"profile_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"thank_you_title" varchar(200) DEFAULT 'Terima kasih!' NOT NULL,
	"thank_you_message" text DEFAULT 'Jawaban Anda telah tersimpan.' NOT NULL,
	"demo_account_enabled" boolean DEFAULT false NOT NULL,
	"demo_account_label" varchar(120) DEFAULT 'Akun Demo' NOT NULL,
	"demo_account_email" varchar(255) DEFAULT '' NOT NULL,
	"demo_account_password" varchar(255) DEFAULT '' NOT NULL,
	"demo_account_note" text DEFAULT '' NOT NULL,
	"enable_click_tracking" boolean DEFAULT true NOT NULL,
	"enable_session_replay" boolean DEFAULT true NOT NULL,
	"enable_sus" boolean DEFAULT true NOT NULL,
	"verified_at" timestamp with time zone,
	"preview_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "survey_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"answer_value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "survey_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"study_id" uuid NOT NULL,
	"order_index" integer NOT NULL,
	"question_type" "survey_question_type" NOT NULL,
	"prompt" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_required" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "click_events" ADD CONSTRAINT "click_events_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "click_events" ADD CONSTRAINT "click_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "click_events" ADD CONSTRAINT "click_events_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_results" ADD CONSTRAINT "mission_results_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_results" ADD CONSTRAINT "mission_results_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_snapshots" ADD CONSTRAINT "page_snapshots_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "replay_chunks" ADD CONSTRAINT "replay_chunks_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_answers" ADD CONSTRAINT "survey_answers_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_answers" ADD CONSTRAINT "survey_answers_question_id_survey_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."survey_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_questions" ADD CONSTRAINT "survey_questions_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "click_events_heatmap_idx" ON "click_events" USING btree ("study_id","page_url","viewport_bucket");--> statement-breakpoint
CREATE INDEX "click_events_mission_url_idx" ON "click_events" USING btree ("mission_id","page_url");--> statement-breakpoint
CREATE INDEX "click_events_session_idx" ON "click_events" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mission_results_session_mission_uidx" ON "mission_results" USING btree ("session_id","mission_id");--> statement-breakpoint
CREATE INDEX "mission_results_mission_status_idx" ON "mission_results" USING btree ("mission_id","status");--> statement-breakpoint
CREATE INDEX "missions_study_order_idx" ON "missions" USING btree ("study_id","order_index");--> statement-breakpoint
CREATE UNIQUE INDEX "page_snapshots_unique_view_uidx" ON "page_snapshots" USING btree ("study_id","normalized_url","viewport_bucket");--> statement-breakpoint
CREATE UNIQUE INDEX "replay_chunks_session_idx_uidx" ON "replay_chunks" USING btree ("session_id","chunk_index");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_uidx" ON "sessions" USING btree ("session_token");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_study_seq_uidx" ON "sessions" USING btree ("study_id","participant_seq");--> statement-breakpoint
CREATE INDEX "sessions_study_preview_status_idx" ON "sessions" USING btree ("study_id","is_preview","status");--> statement-breakpoint
CREATE INDEX "sessions_study_activity_idx" ON "sessions" USING btree ("study_id","last_activity_at");--> statement-breakpoint
CREATE UNIQUE INDEX "studies_short_code_uidx" ON "studies" USING btree ("short_code");--> statement-breakpoint
CREATE INDEX "studies_user_id_idx" ON "studies" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "studies_target_origin_idx" ON "studies" USING btree ("target_origin");--> statement-breakpoint
CREATE UNIQUE INDEX "survey_answers_session_question_uidx" ON "survey_answers" USING btree ("session_id","question_id");--> statement-breakpoint
CREATE INDEX "survey_questions_study_order_idx" ON "survey_questions" USING btree ("study_id","order_index");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uidx" ON "users" USING btree ("email");