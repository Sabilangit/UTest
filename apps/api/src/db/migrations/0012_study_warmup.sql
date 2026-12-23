-- Optional 5-second interactive warm-up card before Task 1 (zero contamination of Task 1 metrics)
ALTER TABLE "studies" ADD COLUMN IF NOT EXISTS "enable_warmup" boolean DEFAULT false NOT NULL;
