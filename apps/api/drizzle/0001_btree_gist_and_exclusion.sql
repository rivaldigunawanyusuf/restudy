CREATE EXTENSION IF NOT EXISTS "pgcrypto";
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "btree_gist";
--> statement-breakpoint
ALTER TABLE "study_meets"
ADD CONSTRAINT "no_overlapping_active_meets"
EXCLUDE USING gist (
  "pod_id" WITH =,
  tstzrange("start_time", "end_time", '[)') WITH &&
)
WHERE ("status" IN ('SCHEDULED', 'CHECKIN_OPEN', 'ACTIVE', 'QUIZ_ACTIVE'));
