ALTER TYPE "public"."user_role" ADD VALUE IF NOT EXISTS 'CLUB_LEADER';--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "public"."club_member_role" AS ENUM('CAPTAIN', 'MENTOR', 'MEMBER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "public"."kudos_badge" AS ENUM('CLEAR_EXPLAINER', 'GREAT_MCQ', 'ON_TIME_HERO');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "club_name" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "club_bio" text;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "accent_hex" varchar(16) DEFAULT '#1D4ED8' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_courses" ADD COLUMN IF NOT EXISTS "club_role" "public"."club_member_role" DEFAULT 'MEMBER' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_courses" ADD COLUMN IF NOT EXISTS "joined_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "study_meets" ADD COLUMN IF NOT EXISTS "vibe_preset" varchar(32) DEFAULT 'EXAM_DRILL' NOT NULL;--> statement-breakpoint
ALTER TABLE "study_meets" ADD COLUMN IF NOT EXISTS "is_club_featured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "meet_kudos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "meet_id" uuid NOT NULL,
  "from_user_id" uuid NOT NULL,
  "to_user_id" uuid NOT NULL,
  "badge" "public"."kudos_badge" NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "meet_kudos_meet_id_study_meets_id_fk" FOREIGN KEY ("meet_id") REFERENCES "public"."study_meets"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "meet_kudos_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action,
  CONSTRAINT "meet_kudos_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action,
  CONSTRAINT "meet_kudos_no_self_award" CHECK ("from_user_id" <> "to_user_id")
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "meet_kudos_unique_idx" ON "meet_kudos" USING btree ("meet_id","from_user_id","to_user_id");
