import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', [
  'STUDENT',
  'CLUB_LEADER',
  'PEER_MENTOR',
  'CAMPUS_STAFF',
]);
export const clubMemberRoleEnum = pgEnum('club_member_role', ['CAPTAIN', 'MENTOR', 'MEMBER']);
export const kudosBadgeEnum = pgEnum('kudos_badge', [
  'CLEAR_EXPLAINER',
  'GREAT_MCQ',
  'ON_TIME_HERO',
]);
export const genderEnum = pgEnum('gender', ['FEMALE', 'MALE', 'UNSPECIFIED']);
export const meetStatusEnum = pgEnum('meet_status', [
  'SCHEDULED',
  'CHECKIN_OPEN',
  'ACTIVE',
  'QUIZ_ACTIVE',
  'COMPLETED',
  'AUTO_RELEASED',
  'CANCELLED',
]);
export const participantStatusEnum = pgEnum('participant_status', [
  'CONFIRMED',
  'WAITLISTED',
  'CANCELLED',
  'NO_SHOW',
]);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  nim: varchar('nim', { length: 32 }).notNull().unique(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  role: userRoleEnum('role').default('STUDENT').notNull(),
  gender: genderEnum('gender').default('UNSPECIFIED').notNull(),
  reliabilityScore: integer('reliability_score').default(100).notNull(),
  consecutiveNoShows: integer('consecutive_no_shows').default(0).notNull(),
  bookingCooldownUntil: timestamp('booking_cooldown_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const courses = pgTable('courses', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  faculty: varchar('faculty', { length: 100 }).notNull(),
  clubName: varchar('club_name', { length: 120 }).default('').notNull(),
  clubBio: text('club_bio'),
  accentHex: varchar('accent_hex', { length: 16 }).default('#1D4ED8').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const syllabusTopics = pgTable('syllabus_topics', {
  id: uuid('id').defaultRandom().primaryKey(),
  courseId: uuid('course_id')
    .notNull()
    .references(() => courses.id, { onDelete: 'cascade' }),
  weekNumber: integer('week_number').notNull(),
  title: varchar('title', { length: 200 }).notNull(),
  sortOrder: integer('sort_order').notNull(),
});

export const userCourses = pgTable(
  'user_courses',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    clubRole: clubMemberRoleEnum('club_role').default('MEMBER').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.courseId] })],
);

export const buildings = pgTable('buildings', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  checkinRadiusMeters: integer('checkin_radius_meters').default(150).notNull(),
  openTimeWib: time('open_time_wib').default('09:00').notNull(),
  closeTimeWib: time('close_time_wib').default('18:00').notNull(),
});

export const pods = pgTable('pods', {
  id: uuid('id').defaultRandom().primaryKey(),
  buildingId: uuid('building_id')
    .notNull()
    .references(() => buildings.id, { onDelete: 'cascade' }),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 60 }).notNull(),
  capacity: integer('capacity').notNull(),
  floorX: integer('floor_x').notNull(),
  floorY: integer('floor_y').notNull(),
  floorW: integer('floor_w').notNull(),
  floorH: integer('floor_h').notNull(),
  isMaintenance: boolean('is_maintenance').default(false).notNull(),
  qrSecret: text('qr_secret').notNull(),
  kioskToken: varchar('kiosk_token', { length: 128 }).notNull().unique(),
});

export const podBlocks = pgTable(
  'pod_blocks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    podId: uuid('pod_id')
      .notNull()
      .references(() => pods.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    reason: varchar('reason', { length: 200 }).notNull(),
    startTime: timestamp('start_time', { withTimezone: true }).notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [check('pod_blocks_end_after_start', sql`${table.endTime} > ${table.startTime}`)],
);

export const studyMeets = pgTable(
  'study_meets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    podId: uuid('pod_id')
      .notNull()
      .references(() => pods.id),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id),
    hostId: uuid('host_id')
      .notNull()
      .references(() => users.id),
    title: varchar('title', { length: 160 }).notNull(),
    goalNote: text('goal_note'),
    startTime: timestamp('start_time', { withTimezone: true }).notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).notNull(),
    seatLimit: integer('seat_limit').notNull(),
    comfortTags: text('comfort_tags')
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    vibePreset: varchar('vibe_preset', { length: 32 }).default('EXAM_DRILL').notNull(),
    isClubFeatured: boolean('is_club_featured').default(false).notNull(),
    status: meetStatusEnum('status').default('SCHEDULED').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('study_meets_end_after_start', sql`${table.endTime} > ${table.startTime}`),
    check('study_meets_seat_limit_min', sql`${table.seatLimit} >= 2`),
  ],
);

export const meetChecklistItems = pgTable(
  'meet_checklist_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meetId: uuid('meet_id')
      .notNull()
      .references(() => studyMeets.id, { onDelete: 'cascade' }),
    syllabusTopicId: uuid('syllabus_topic_id')
      .notNull()
      .references(() => syllabusTopics.id),
    isCompleted: boolean('is_completed').default(false).notNull(),
    completedBy: uuid('completed_by').references(() => users.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('meet_checklist_meet_topic_idx').on(table.meetId, table.syllabusTopicId)],
);

export const meetMaterials = pgTable('meet_materials', {
  id: uuid('id').defaultRandom().primaryKey(),
  meetId: uuid('meet_id')
    .notNull()
    .references(() => studyMeets.id, { onDelete: 'cascade' }),
  uploadedBy: uuid('uploaded_by')
    .notNull()
    .references(() => users.id),
  title: varchar('title', { length: 150 }).notNull(),
  fileKey: text('file_key'),
  externalUrl: text('external_url'),
  mimeType: varchar('mime_type', { length: 64 }).notNull(),
  sizeBytes: integer('size_bytes').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const meetParticipants = pgTable(
  'meet_participants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meetId: uuid('meet_id')
      .notNull()
      .references(() => studyMeets.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    status: participantStatusEnum('status').notNull(),
    waitlistPosition: integer('waitlist_position'),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    checkinLat: doublePrecision('checkin_lat'),
    checkinLng: doublePrecision('checkin_lng'),
    checkinDistanceM: doublePrecision('checkin_distance_m'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('meet_participants_meet_user_idx').on(table.meetId, table.userId)],
);

export const meetMcqs = pgTable(
  'meet_mcqs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meetId: uuid('meet_id')
      .notNull()
      .references(() => studyMeets.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    syllabusTopicId: uuid('syllabus_topic_id').references(() => syllabusTopics.id),
    questionText: text('question_text').notNull(),
    optionA: text('option_a').notNull(),
    optionB: text('option_b').notNull(),
    optionC: text('option_c').notNull(),
    optionD: text('option_d').notNull(),
    correctOption: char('correct_option', { length: 1 }).notNull(),
    explanation: text('explanation'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('meet_mcqs_meet_author_idx').on(table.meetId, table.authorId),
    check('meet_mcqs_correct_option_check', sql`${table.correctOption} IN ('A', 'B', 'C', 'D')`),
  ],
);

export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meetId: uuid('meet_id')
      .notNull()
      .references(() => studyMeets.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    totalQuestions: integer('total_questions').notNull(),
    correctCount: integer('correct_count').notNull(),
    scorePercent: numeric('score_percent', { precision: 5, scale: 2 }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('quiz_attempts_meet_user_idx').on(table.meetId, table.userId)],
);

export const quizAnswers = pgTable(
  'quiz_answers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => quizAttempts.id, { onDelete: 'cascade' }),
    mcqId: uuid('mcq_id')
      .notNull()
      .references(() => meetMcqs.id),
    selectedOption: char('selected_option', { length: 1 }).notNull(),
    isCorrect: boolean('is_correct').notNull(),
  },
  (table) => [
    uniqueIndex('quiz_answers_attempt_mcq_idx').on(table.attemptId, table.mcqId),
    check('quiz_answers_selected_option_check', sql`${table.selectedOption} IN ('A', 'B', 'C', 'D')`),
  ],
);

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const telemetryEvents = pgTable('telemetry_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id'),
  meetId: uuid('meet_id'),
  eventType: varchar('event_type', { length: 64 }).notNull(),
  durationMs: integer('duration_ms'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const meetKudos = pgTable(
  'meet_kudos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meetId: uuid('meet_id')
      .notNull()
      .references(() => studyMeets.id, { onDelete: 'cascade' }),
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => users.id),
    badge: kudosBadgeEnum('badge').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('meet_kudos_unique_idx').on(table.meetId, table.fromUserId, table.toUserId),
    check('meet_kudos_no_self_award', sql`${table.fromUserId} <> ${table.toUserId}`),
  ],
);
