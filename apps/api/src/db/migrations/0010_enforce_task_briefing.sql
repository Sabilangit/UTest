ALTER TABLE "missions" ALTER COLUMN "guardrail_config" SET DEFAULT '{"strictGuardEnabled":false,"strictGuardMode":"block_list","blockedSelectors":[],"allowedSelectors":[],"strictGuardMessage":"Ups, bukan tombol ini. Coba lihat petunjuk.","smartFrictionEnabled":false,"triggerOnRageClick":true,"deadClickThreshold":2,"maxClicksBeforeHint":0,"idleHintSeconds":0,"offPathGuardEnabled":false,"allowedUrlPatterns":[],"visualHintEnabled":true,"visualHintSelector":"","autoNavigateStartUrl":true,"showBriefingBeforeStart":true,"checkpoints":[],"checkpointEnforce":true,"checkpointOrder":"any","showCheckpointsInBar":false}'::jsonb;
--> statement-breakpoint
UPDATE "missions"
SET "guardrail_config" = jsonb_set(
  COALESCE("guardrail_config", '{}'::jsonb),
  '{showBriefingBeforeStart}',
  'true'::jsonb,
  true
)
WHERE COALESCE("guardrail_config"->>'showBriefingBeforeStart', '') IS DISTINCT FROM 'true';
