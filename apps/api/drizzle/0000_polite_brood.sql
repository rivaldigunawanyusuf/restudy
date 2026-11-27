CREATE TYPE "public"."gender" AS ENUM('FEMALE', 'MALE', 'UNSPECIFIED');--> statement-breakpoint
CREATE TYPE "public"."meet_status" AS ENUM('SCHEDULED', 'CHECKIN_OPEN', 'ACTIVE', 'QUIZ_ACTIVE', 'COMPLETED', 'AUTO_RELEASED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."participant_status" AS ENUM('CONFIRMED', 'WAITLISTED', 'CANCELLED', 'NO_SHOW');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('STUDENT', 'PEER_MENTOR', 'CAMPUS_STAFF');--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"checkin_radius_meters" integer DEFAULT 150 NOT NULL,
	"open_time_wib" time DEFAULT '09:00' NOT NULL,
	"close_time_wib" time DEFAULT '18:00' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(150) NOT NULL,
	"faculty" varchar(100) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "courses_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "meet_checklist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meet_id" uuid NOT NULL,
	"syllabus_topic_id" uuid NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"completed_by" uuid,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "meet_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meet_id" uuid NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"title" varchar(150) NOT NULL,
	"file_key" text,
	"external_url" text,
	"mime_type" varchar(64) NOT NULL,
	"size_bytes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meet_mcqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meet_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"syllabus_topic_id" uuid,
	"question_text" text NOT NULL,
	"option_a" text NOT NULL,
	"option_b" text NOT NULL,
	"option_c" text NOT NULL,
	"option_d" text NOT NULL,
	"correct_option" char(1) NOT NULL,
	"explanation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meet_mcqs_correct_option_check" CHECK ("meet_mcqs"."correct_option" IN ('A', 'B', 'C', 'D'))
);
--> statement-breakpoint
CREATE TABLE "meet_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meet_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" "participant_status" NOT NULL,
	"waitlist_position" integer,
	"checked_in_at" timestamp with time zone,
	"checkin_lat" double precision,
	"checkin_lng" double precision,
	"checkin_distance_m" double precision,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pod_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pod_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"reason" varchar(200) NOT NULL,
	"start_time" timestamp with time zone NOT NULL,
	"end_time" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pod_blocks_end_after_start" CHECK ("pod_blocks"."end_time" > "pod_blocks"."start_time")
);
--> statement-breakpoint
CREATE TABLE "pods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"building_id" uuid NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(60) NOT NULL,
	"capacity" integer NOT NULL,
	"floor_x" integer NOT NULL,
	"floor_y" integer NOT NULL,
	"floor_w" integer NOT NULL,
	"floor_h" integer NOT NULL,
	"is_maintenance" boolean DEFAULT false NOT NULL,
	"qr_secret" text NOT NULL,
	"kiosk_token" varchar(128) NOT NULL,
	CONSTRAINT "pods_code_unique" UNIQUE("code"),
	CONSTRAINT "pods_kiosk_token_unique" UNIQUE("kiosk_token")
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "quiz_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"mcq_id" uuid NOT NULL,
	"selected_option" char(1) NOT NULL,
	"is_correct" boolean NOT NULL,
	CONSTRAINT "quiz_answers_selected_option_check" CHECK ("quiz_answers"."selected_option" IN ('A', 'B', 'C', 'D'))
);
--> statement-breakpoint
CREATE TABLE "quiz_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meet_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"total_questions" integer NOT NULL,
	"correct_count" integer NOT NULL,
	"score_percent" numeric(5, 2) NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "study_meets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pod_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"title" varchar(160) NOT NULL,
	"goal_note" text,
	"start_time" timestamp with time zone NOT NULL,
	"end_time" timestamp with time zone NOT NULL,
	"seat_limit" integer NOT NULL,
	"comfort_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "meet_status" DEFAULT 'SCHEDULED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "study_meets_end_after_start" CHECK ("study_meets"."end_time" > "study_meets"."start_time"),
	CONSTRAINT "study_meets_seat_limit_min" CHECK ("study_meets"."seat_limit" >= 2)
);
--> statement-breakpoint
CREATE TABLE "syllabus_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"week_number" integer NOT NULL,
	"title" varchar(200) NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telemetry_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"meet_id" uuid,
	"event_type" varchar(64) NOT NULL,
	"duration_ms" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_courses" (
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	CONSTRAINT "user_courses_user_id_course_id_pk" PRIMARY KEY("user_id","course_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"nim" varchar(32) NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"role" "user_role" DEFAULT 'STUDENT' NOT NULL,
	"gender" "gender" DEFAULT 'UNSPECIFIED' NOT NULL,
	"reliability_score" integer DEFAULT 100 NOT NULL,
	"consecutive_no_shows" integer DEFAULT 0 NOT NULL,
	"booking_cooldown_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_nim_unique" UNIQUE("nim")
);
--> statement-breakpoint
ALTER TABLE "meet_checklist_items" ADD CONSTRAINT "meet_checklist_items_meet_id_study_meets_id_fk" FOREIGN KEY ("meet_id") REFERENCES "public"."study_meets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_checklist_items" ADD CONSTRAINT "meet_checklist_items_syllabus_topic_id_syllabus_topics_id_fk" FOREIGN KEY ("syllabus_topic_id") REFERENCES "public"."syllabus_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_checklist_items" ADD CONSTRAINT "meet_checklist_items_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_materials" ADD CONSTRAINT "meet_materials_meet_id_study_meets_id_fk" FOREIGN KEY ("meet_id") REFERENCES "public"."study_meets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_materials" ADD CONSTRAINT "meet_materials_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_mcqs" ADD CONSTRAINT "meet_mcqs_meet_id_study_meets_id_fk" FOREIGN KEY ("meet_id") REFERENCES "public"."study_meets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_mcqs" ADD CONSTRAINT "meet_mcqs_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_mcqs" ADD CONSTRAINT "meet_mcqs_syllabus_topic_id_syllabus_topics_id_fk" FOREIGN KEY ("syllabus_topic_id") REFERENCES "public"."syllabus_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_participants" ADD CONSTRAINT "meet_participants_meet_id_study_meets_id_fk" FOREIGN KEY ("meet_id") REFERENCES "public"."study_meets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meet_participants" ADD CONSTRAINT "meet_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pod_blocks" ADD CONSTRAINT "pod_blocks_pod_id_pods_id_fk" FOREIGN KEY ("pod_id") REFERENCES "public"."pods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pod_blocks" ADD CONSTRAINT "pod_blocks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pods" ADD CONSTRAINT "pods_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_attempt_id_quiz_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."quiz_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_mcq_id_meet_mcqs_id_fk" FOREIGN KEY ("mcq_id") REFERENCES "public"."meet_mcqs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_meet_id_study_meets_id_fk" FOREIGN KEY ("meet_id") REFERENCES "public"."study_meets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_meets" ADD CONSTRAINT "study_meets_pod_id_pods_id_fk" FOREIGN KEY ("pod_id") REFERENCES "public"."pods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_meets" ADD CONSTRAINT "study_meets_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_meets" ADD CONSTRAINT "study_meets_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_courses" ADD CONSTRAINT "user_courses_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meet_checklist_meet_topic_idx" ON "meet_checklist_items" USING btree ("meet_id","syllabus_topic_id");--> statement-breakpoint
CREATE UNIQUE INDEX "meet_mcqs_meet_author_idx" ON "meet_mcqs" USING btree ("meet_id","author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "meet_participants_meet_user_idx" ON "meet_participants" USING btree ("meet_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_answers_attempt_mcq_idx" ON "quiz_answers" USING btree ("attempt_id","mcq_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_attempts_meet_user_idx" ON "quiz_attempts" USING btree ("meet_id","user_id");