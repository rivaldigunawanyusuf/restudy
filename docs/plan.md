# Technical Architecture & Phased Implementation Plan — Restudy

## 1. System Architecture & Monorepo Layout

Restudy uses a **pnpm Workspace Monorepo** separating the Nuxt 3 PWA frontend, NestJS modular backend, shared TypeScript contracts, and local container infrastructure.

```text
restudy/
├── apps/
│   ├── web/                  # Nuxt 3 PWA (Tailwind CSS, Nuxt UI, Pinia, @vite-pwa/nuxt)
│   └── api/                  # NestJS API (Drizzle ORM, Socket.IO, BullMQ, web-push)
├── packages/
│   └── shared/               # Shared Zod schemas, TS enums/DTOs, Haversine & time utils
├── infra/
│   └── docker-compose.yml    # PostgreSQL 16, Redis 7, MinIO (S3-compatible)
├── docs/
│   ├── prd.md
│   ├── plan.md
│   └── memory.md
├── pnpm-workspace.yaml
└── package.json
```

### Core Runtime Topology
- **Client (Nuxt 3 PWA):** Communicates with NestJS via REST (`/api/v1/*`) and Socket.IO (`/ws`), caches app shell + study PDFs via Workbox Service Worker, and receives VAPID Web Push notifications.
- **API & Realtime Server (NestJS):** Owns all business invariants, PostgreSQL transactions, HMAC-TOTP QR validation, S3 presigned URLs, Socket.IO broadcasts, and BullMQ worker execution.
- **PostgreSQL 16:** Primary relational store with `btree_gist` extension enabled for airtight temporal room locking.
- **Redis 7 + BullMQ:** Manages delayed precision jobs (`remind-15m`, `auto-release-10m`, `start-quiz-10m`, `complete-meet`) and pub/sub readiness.
- **MinIO (Local) / Cloudflare R2 (Prod):** S3-compatible object storage for pinned course PDFs.

---

## 2. Locked Technology Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| Package Manager | `pnpm` (v9+) | Fast deterministic workspace monorepo |
| Frontend Framework | `Nuxt 3` (TypeScript, SSR disabled or hybrid SPA+PWA) | Mobile-first PWA |
| PWA Plugin | `@vite-pwa/nuxt` (Workbox) | Manifest, offline caching, push service worker |
| Styling & UI | `Tailwind CSS` + `@nuxt/ui` + `lucide-vue-next` | Rapid, accessible mobile/desktop UI |
| State Management | `Pinia` | Auth, room map, active meet, quiz state |
| QR Scanning | `html5-qrcode` | Cross-browser mobile camera QR scanner |
| Backend Framework | `NestJS` (TypeScript) | Clean modular architecture |
| ORM & Migrations | `Drizzle ORM` + `drizzle-kit` | Type-safe SQL + native Postgres `gist` support |
| Validation | `Zod` (via `packages/shared`) | End-to-end schema validation |
| Job Queue | `BullMQ` + `ioredis` | Precision delayed jobs for auto-release & quizzes |
| Realtime | `Socket.IO` (`@nestjs/platform-socket.io`) | Live pod map, rotating QR sync, shared checklist |
| Push Notifications | `web-push` (VAPID) | Waitlist promotion, check-in alerts, quiz start |
| Object Storage | `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` | PDF uploads/downloads to MinIO/R2 |
| Testing | `Vitest` (unit/integration) + `Playwright` (E2E) | Concurrency, QR, and full-flow verification |

---

## 3. Database Schema Design (PostgreSQL 16 + Drizzle ORM)

### Required Extensions
```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";
```

### Core Tables & Constraints

1. **`users`**
   - `id` (UUID PK)
   - `email` (VARCHAR UNIQUE NOT NULL)
   - `password_hash` (TEXT NOT NULL)
   - `nim` (VARCHAR(32) UNIQUE NOT NULL)
   - `full_name` (VARCHAR(120) NOT NULL)
   - `role` (ENUM: `STUDENT`, `CLUB_LEADER`, `PEER_MENTOR`, `CAMPUS_STAFF`)
   - `gender` (ENUM: `FEMALE`, `MALE`, `UNSPECIFIED`)
   - `reliability_score` (INT DEFAULT 100 NOT NULL)
   - `consecutive_no_shows` (INT DEFAULT 0 NOT NULL)
   - `booking_cooldown_until` (TIMESTAMPTZ NULL)
   - `created_at`, `updated_at` (TIMESTAMPTZ)

2. **`courses`** & **`syllabus_topics`** & **`user_courses`**
   - `courses`: `id` (UUID PK), `code` (VARCHAR(20) UNIQUE, e.g. `IF2110`), `name` (VARCHAR(150)), `faculty` (VARCHAR(100)), `club_name` (VARCHAR(120)), `club_bio` (TEXT NULL), `accent_hex` (VARCHAR(16)), `is_active` (BOOLEAN DEFAULT true).
   - `syllabus_topics`: `id` (UUID PK), `course_id` (FK -> `courses.id` CASCADE), `week_number` (INT), `title` (VARCHAR(200)), `sort_order` (INT).
   - `user_courses`: Composite PK (`user_id`, `course_id`), `club_role` (ENUM `club_member_role`: `CAPTAIN`, `MENTOR`, `MEMBER`), `joined_at` (TIMESTAMPTZ).

3. **`buildings`** & **`pods`**
   - `buildings`: `id` (UUID PK), `name` (VARCHAR(120)), `latitude` (DOUBLE PRECISION), `longitude` (DOUBLE PRECISION), `checkin_radius_meters` (INT DEFAULT 150), `open_time_wib` (TIME DEFAULT `'09:00'`), `close_time_wib` (TIME DEFAULT `'18:00'`).
   - `pods`: `id` (UUID PK), `building_id` (FK), `code` (VARCHAR(20) UNIQUE, e.g. `POD-01`), `name` (VARCHAR(60)), `capacity` (INT NOT NULL), `floor_x` (INT), `floor_y` (INT), `floor_w` (INT), `floor_h` (INT), `is_maintenance` (BOOLEAN DEFAULT false), `qr_secret` (TEXT NOT NULL — per-pod HMAC secret), `kiosk_token` (VARCHAR(128) UNIQUE NOT NULL).

4. **`pod_blocks`** (Staff administrative maintenance/event holds)
   - `id` (UUID PK), `pod_id` (FK), `created_by` (FK -> `users.id`), `reason` (VARCHAR(200)), `start_time` (TIMESTAMPTZ), `end_time` (TIMESTAMPTZ), `created_at` (TIMESTAMPTZ).

5. **`study_meets`** (Core Aggregate)
   - `id` (UUID PK)
   - `pod_id` (FK -> `pods.id` NOT NULL)
   - `course_id` (FK -> `courses.id` NOT NULL)
   - `host_id` (FK -> `users.id` NOT NULL)
   - `title` (VARCHAR(160) NOT NULL)
   - `goal_note` (TEXT NULL)
   - `start_time` (TIMESTAMPTZ NOT NULL)
   - `end_time` (TIMESTAMPTZ NOT NULL)
   - `seat_limit` (INT NOT NULL)
   - `comfort_tags` (TEXT[] DEFAULT `'{}'`) , values: `GIRLS_ONLY`, `SILENT_FOCUS`, `PEER_MENTOR_ASSISTED`
   - `vibe_preset` (VARCHAR(32) DEFAULT `'EXAM_DRILL'`) , values: `EXAM_DRILL`, `HOMEWORK_JAM`, `CONCEPT_REVIEW`, `SILENT_SPRINT`
   - `is_club_featured` (BOOLEAN DEFAULT false NOT NULL)
   - `status` (ENUM: `SCHEDULED`, `CHECKIN_OPEN`, `ACTIVE`, `QUIZ_ACTIVE`, `COMPLETED`, `AUTO_RELEASED`, `CANCELLED`)
   - `created_at`, `updated_at` (TIMESTAMPTZ)
   - **CRITICAL EXCLUSION CONSTRAINT (Prevents Double-Booking at DB Level):**
     ```sql
     ALTER TABLE study_meets
     ADD CONSTRAINT no_overlapping_active_meets
     EXCLUDE USING gist (
       pod_id WITH =,
       tstzrange(start_time, end_time, '[)') WITH &&
     )
     WHERE (status IN ('SCHEDULED', 'CHECKIN_OPEN', 'ACTIVE', 'QUIZ_ACTIVE'));
     ```
   - **CHECK CONSTRAINTS:** `end_time > start_time`, `seat_limit >= 2`.

6. **`meet_checklist_items`** (Pinned syllabus items for a meet)
   - `id` (UUID PK), `meet_id` (FK -> `study_meets.id` CASCADE), `syllabus_topic_id` (FK -> `syllabus_topics.id`), `is_completed` (BOOLEAN DEFAULT false), `completed_by` (FK -> `users.id` NULL), `completed_at` (TIMESTAMPTZ NULL).
   - Unique index on (`meet_id`, `syllabus_topic_id`).

7. **`meet_materials`** (Pinned PDFs / links)
   - `id` (UUID PK), `meet_id` (FK CASCADE), `uploaded_by` (FK -> `users.id`), `title` (VARCHAR(150)), `file_key` (TEXT NULL — S3 object key), `external_url` (TEXT NULL), `mime_type` (VARCHAR(64)), `size_bytes` (INT), `created_at` (TIMESTAMPTZ).

8. **`meet_participants`** (Confirmed seats & FIFO waitlist)
   - `id` (UUID PK), `meet_id` (FK CASCADE), `user_id` (FK), `status` (ENUM: `CONFIRMED`, `WAITLISTED`, `CANCELLED`, `NO_SHOW`), `waitlist_position` (INT NULL), `checked_in_at` (TIMESTAMPTZ NULL), `checkin_lat` (DOUBLE PRECISION NULL), `checkin_lng` (DOUBLE PRECISION NULL), `checkin_distance_m` (DOUBLE PRECISION NULL), `joined_at` (TIMESTAMPTZ DEFAULT now()).
   - Unique index on (`meet_id`, `user_id`).

9. **`meet_mcqs`** (Peer-contributed Ticket-to-Join questions)
   - `id` (UUID PK), `meet_id` (FK CASCADE), `author_id` (FK -> `users.id`), `syllabus_topic_id` (FK NULL), `question_text` (TEXT NOT NULL), `option_a` (TEXT NOT NULL), `option_b` (TEXT NOT NULL), `option_c` (TEXT NOT NULL), `option_d` (TEXT NOT NULL), `correct_option` (CHAR(1) CHECK IN ('A','B','C','D')), `explanation` (TEXT NULL), `created_at` (TIMESTAMPTZ).
   - Unique index on (`meet_id`, `author_id`).

10. **`quiz_attempts`** & **`quiz_answers`**
    - `quiz_attempts`: `id` (UUID PK), `meet_id` (FK CASCADE), `user_id` (FK), `total_questions` (INT), `correct_count` (INT), `score_percent` (NUMERIC(5,2)), `started_at`, `submitted_at` (TIMESTAMPTZ). Unique (`meet_id`, `user_id`).
    - `quiz_answers`: `id` (UUID PK), `attempt_id` (FK -> `quiz_attempts.id` CASCADE), `mcq_id` (FK -> `meet_mcqs.id`), `selected_option` (CHAR(1)), `is_correct` (BOOLEAN). Unique (`attempt_id`, `mcq_id`).

11. **`push_subscriptions`**, **`telemetry_events`** & **`meet_kudos`**
    - `push_subscriptions`: `id` (UUID PK), `user_id` (FK CASCADE), `endpoint` (TEXT UNIQUE), `p256dh` (TEXT), `auth` (TEXT), `created_at`.
    - `telemetry_events`: `id` (UUID PK), `user_id` (UUID NULL), `meet_id` (UUID NULL), `event_type` (VARCHAR(64)), `duration_ms` (INT NULL), `metadata` (JSONB), `created_at` (TIMESTAMPTZ).
    - `meet_kudos`: `id` (UUID PK), `meet_id` (FK CASCADE), `from_user_id` (FK), `to_user_id` (FK), `badge` (ENUM `kudos_badge`: `CLEAR_EXPLAINER`, `GREAT_MCQ`, `ON_TIME_HERO`), `created_at` (TIMESTAMPTZ). Unique (`meet_id`, `from_user_id`, `to_user_id`), check `from_user_id <> to_user_id`.

---

## 4. Study Meet Lifecycle State Machine

```text
                       [Cancel by Host]
                 +---------------------------+
                 |                           v
[SCHEDULED] -----+----> [CHECKIN_OPEN] ----> [CANCELLED]
  (created)      (t = start - 5m)  |
                                   |
        +--------------------------+--------------------------+
        | (t = start + 10m & 0 check-ins)                     | (First valid QR check-in)
        v                                                     v
 [AUTO_RELEASED]                                          [ACTIVE]
 (Pod unlocked,                                      (Shared checklist live)
  Host penalized)                                             |
                                                              | (t = end - 10m OR Host trigger)
                                                              v
                                                        [QUIZ_ACTIVE]
                                                    (Crowd-sourced quiz open)
                                                              |
                                                              | (t = end_time)
                                                              v
                                                         [COMPLETED]
                                                    (Archive & scores locked)
```

---

## 5. REST API Contract (`/api/v1`)

### Standardized Error Response
```json
{
  "error": {
    "code": "SEAT_FULL | POD_CONFLICT | COMFORT_FILTER_DENIED | QR_EXPIRED | GEOFENCE_OUT_OF_RANGE | COOLDOWN_ACTIVE",
    "message": "Human-readable explanation",
    "details": {}
  }
}
```

### Endpoint Groups
- **Auth & Profile (`/auth`, `/users`):**
  - `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`
  - `PUT /users/me/courses` (update enrolled courses), `GET /users/me/stats`
- **Courses & Syllabi (`/courses`):**
  - `GET /courses` (list active courses + topics), `GET /courses/:id/syllabus`
- **Pods & Live Map (`/pods`):**
  - `GET /pods/live` (8 pods with computed real-time status, current meet summary, next free slot)
  - `GET /pods/:id/schedule?date=YYYY-MM-DD` (available 30-min grid slots `09:00`–`18:00` WIB)
- **Study Meets (`/meets`):**
  - `GET /meets?courseId=&courseIds=&tag=&openOnly=&clubFeatured=&date=&joined=` (filtered active lobbies with `rosterPreview`)
  - `POST /meets` (create Study Meet + initial checklist + host MCQ)
  - `GET /meets/:id` (full detail, Confirmed vs Waitlist roster, checklist, materials, user eligibility)
  - `POST /meets/:id/join` (atomic seat claim or waitlist + required MCQ payload)
  - `DELETE /meets/:id/leave` (leave seat + auto-promote waitlist; or cancel if host)
  - `POST /meets/:id/materials/presign` (generate S3 PUT presigned URL for PDF upload)
  - `POST /meets/:id/materials` (confirm uploaded PDF metadata or attach link)
  - `GET /meets/:id/materials/:materialId/download` (presigned PDF GET URL or external link)
- **Check-In, Kiosk & Live Hub (`/checkin`, `/kiosk`, `/meets/:id/checklist`):**
  - `GET /kiosk/pods/:podId/state?token=<kiosk_token>` (current pod status + rotating QR token + TTL)
  - `GET /meets/:id/host-qr` (fallback rotating QR for host after GPS verification)
  - `POST /meets/:id/checkin` (verify rotating QR token + geolocation Haversine check)
  - `PATCH /meets/:id/checklist/:itemId` (toggle syllabus topic + broadcast Socket.IO)
- **Post-Session Quiz & Peer Kudos (`/meets/:id/quiz`, `/meets/:id/kudos`):**
  - `POST /meets/:id/quiz/trigger` (optional early trigger by Host within last 15 mins)
  - `GET /meets/:id/quiz` (fetch shuffled MCQs excluding user's own question, without `correct_option`)
  - `POST /meets/:id/quiz/submit` (grade answers, persist `quiz_attempts`, return breakdown & explanations)
  - `POST /meets/:id/kudos` (submit deterministic Peer Kudos badge to fellow checked-in participants)
  - `GET /users/me/archive` (past sessions + quiz questions & explanations)
- **Push & Telemetry (`/push`, `/telemetry`):**
  - `GET /push/vapid-public-key`, `POST /push/subscribe`, `DELETE /push/subscribe`
  - `POST /telemetry/events` (log setup/join funnel timing)
- **Campus Staff Admin (`/admin`):**
  - `PATCH /admin/pods/:id/maintenance`, `POST /admin/pods/:id/blocks`, `DELETE /admin/blocks/:blockId`
  - `POST /admin/courses`, `POST /admin/courses/:id/syllabus`
  - `GET /admin/analytics?from=&to=`, `GET /admin/export/csv?from=&to=`

---

## 6. Real-Time WebSocket Events & BullMQ Jobs

### Socket.IO Namespaces & Rooms
- Room `map:live`:
  - `pod:status_updated` `{ podId, status, activeMeetSummary }`
- Room `meet:<meetId>`:
  - `meet:state_changed` `{ meetId, status, timestamp }`
  - `meet:seat_updated` `{ meetId, confirmedCount, waitlistCount, seatLimit }`
  - `meet:checkin_recorded` `{ meetId, userId, checkedInCount }`
  - `checklist:toggled` `{ meetId, itemId, isCompleted, completedBy }`
- Room `kiosk:<podId>`:
  - `kiosk:qr_rotated` `{ podId, token, expiresAt }` (emitted every `30s` or polled on expiry)

### BullMQ Queue: `meet-lifecycle`
When `POST /meets` succeeds, enqueue idempotent delayed jobs keyed by `meetId`:
1. `remind-15m` (`start_time - 15m`): Send Web Push reminder to confirmed participants.
2. `open-checkin` (`start_time - 5m`): Transition `SCHEDULED` -> `CHECKIN_OPEN`; update map pod to Yellow (`GRACE_PERIOD`).
3. `auto-release-check` (`start_time + 10m`): Check `COUNT(checked_in_at IS NOT NULL)`. If `0`, transition -> `AUTO_RELEASED`, unlock pod (Green), penalize host reliability, emit Socket + Web Push.
4. `start-quiz` (`end_time - 10m`): If status is `ACTIVE`, transition -> `QUIZ_ACTIVE`, emit Socket + Web Push.
5. `complete-meet` (`end_time`): If status in (`ACTIVE`, `QUIZ_ACTIVE`), transition -> `COMPLETED`, mark non-checked-in confirmed members as `NO_SHOW`, update map pod to Green.

---

## 7. Security Algorithms

### 7.1 Rotating Dynamic QR Token (HMAC-SHA256)
- Time step: `T = Math.floor(Date.now() / 30000)` (`30-second` rotation).
- Payload: `payload = "${podId}:${T}"`.
- Signature: `sig = HMAC_SHA256(pod.qr_secret, payload).slice(0, 16)`.
- QR String: `RST1:${podId}:${T}:${sig}`.
- Verification accepts `T`, `T - 1`, or `T + 1` (tolerates +/- 30s clock/scan latency while blocking remote screenshots shared across chats).

### 7.2 Browser Geolocation Geofencing (Haversine)
- Given user `(lat1, lng1)` with `accuracy` (meters) and building `(lat2, lng2)`:
- Compute distance $d$ via Haversine formula in `packages/shared`.
- Effective allowed radius: `allowed = building.checkin_radius_meters + Math.min(accuracy || 0, 50)`.
- Reject with `GEOFENCE_OUT_OF_RANGE` if `d > allowed` (unless `DEV_BYPASS_GEO=true` in non-production).

### 7.3 Transactional Seat Locking
```sql
BEGIN;
SELECT id, seat_limit, status FROM study_meets WHERE id = $1 FOR UPDATE;
-- Count current CONFIRMED seats
-- Verify comfort tags & no overlapping active meet for user
-- Insert meet_mcqs + Insert meet_participants (CONFIRMED or WAITLISTED)
COMMIT;
```

---

## 8. Seed Data Specification (`apps/api/src/db/seed.ts`)
- **1 Building:** `Gedung Labtek V / Fakultas Informatika` (`lat: -6.8906, lng: 107.6105`, radius `150m`, hours `09:00`–`18:00` WIB).
- **8 Discussion Pods:** `POD-01` through `POD-08` (4 pods capacity `4`, 4 pods capacity `6`, laid out on a 2x4 floor plan grid).
- **5 Mock Courses** (with 6–8 syllabus topics each):
  - `IF2110` — Algoritma & Struktur Data
  - `IF2120` — Matematika Diskrit
  - `IF2210` — Pemrograman Berorientasi Objek
  - `IF2230` — Sistem Operasi
  - `MA1101` — Kalkulus I
- **18 Test Accounts:**
  - `14` Students (balanced female/male verified profiles for `GIRLS_ONLY` testing)
  - `2` Peer Mentors (`PEER_MENTOR` role)
  - `2` Campus Staff (`CAMPUS_STAFF` role)
- **Sample Active & Upcoming Study Meets** with pre-populated MCQs and checklist items for immediate exploration.

---

## 9. Phased Execution Roadmap & Checklists

### Phase 0 — Blueprint & Documentation [COMPLETED]
- [x] Author `docs/prd.md`
- [x] Author `docs/plan.md`
- [x] Initialize `docs/memory.md`

### Phase 1 — Monorepo Foundation, Infrastructure & Database Schema [COMPLETED]
- [x] Initialize `pnpm` workspace (`apps/web`, `apps/api`, `packages/shared`) with shared TypeScript & ESLint configs.
- [x] Create `infra/docker-compose.yml` (PostgreSQL 16, Redis 7, MinIO + bucket init) alongside local Homebrew PostgreSQL 16 / Redis / MinIO verification support.
- [x] Implement `packages/shared` (enums, Zod schemas, Haversine util, QR token parser, WIB time helpers).
- [x] Implement full Drizzle ORM schema in `apps/api/src/db/schema.ts` + SQL migration enabling `btree_gist` and `no_overlapping_active_meets` exclusion constraint.
- [x] Implement idempotent seed script (`pnpm --filter api db:seed`).
- [x] Add `/api/v1/health` checking Postgres & Redis connectivity.
- **Verification Gate:** Local Postgres 16 + Redis running (Docker Compose file ready), migration succeeds, seed succeeds, integration test proves PostgreSQL rejects overlapping meets on the same pod (`23P01` exclusion violation), `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` all pass.

### Phase 2 — Auth, Campus Profiles, Courses, Live 8-Pod Map & PWA Shell [COMPLETED]
- [x] Build NestJS `AuthModule` (JWT access + refresh cookie, role/gender guards, Mock Campus SSO login).
- [x] Build `CoursesModule` & `PodsModule` (live occupancy calculation, 09:00–18:00 WIB slot availability).
- [x] Build `StorageModule` (MinIO presigned PDF URLs + MIME/size validation).
- [x] Scaffold Nuxt 3 PWA (`@vite-pwa/nuxt`, manifest, icons, responsive Bottom Nav / Desktop Sidebar, Pinia auth store).
- [x] Implement pages: `/login`, `/onboarding`, `/` (Explore Lobbies), and `/rooms` (Interactive 8-Pod SVG Floor Plan + List View).
- **Verification Gate:** Unit tests for role/gender guards & slot calculation (5/5 passed); integration tests for auth, courses, pods, privacy & MinIO storage (4/4 passed); full `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` passed; live Chrome E2E + Lighthouse accessibility score 100 in both Light & Dark modes.

### Phase 3 — Study Meet Wizard, Transactional Seat Locking & MCQ Entry Gate [COMPLETED]
- [x] Build NestJS `MeetsModule` (`POST /meets`, `GET /meets`, `GET /meets/:id`, `POST /meets/:id/join`, `DELETE /meets/:id/leave`, plus `/meets/:id/materials/*`).
- [x] Implement `SELECT ... FOR UPDATE` transactional seat claiming, FIFO waitlist, and automatic promotion on cancellation.
- [x] Enforce server-side Comfort Filter validation (`GIRLS_ONLY`, `PEER_MENTOR_ASSISTED`) and Reliability Score cooldown check.
- [x] Implement Nuxt pages: `/host` (3-step wizard with PDF/link upload) and `/meets/:id` (Reclub Confirmed/Waitlist Roster, Share Invite & accessible `<dialog>` MCQ Entry Ticket Modal).
- **Verification Gate:** Concurrency test firing 10 simultaneous join requests for 2 remaining seats confirmed strictly 2 additional `CONFIRMED` + 8 `WAITLISTED`; FIFO promotion, H-30m cancel penalty, gender/mentor/cooldown/overlap guards, MinIO PDF upload, and live Chrome + Lighthouse Accessibility 100 all passed.

### Phase 4 - Real-Time Engine, Dynamic QR Check-In, Geolocation & Auto-Release [COMPLETED]
- [x] Build NestJS `KioskModule` & `CheckinModule` (HMAC-SHA256 30s rotating QR + Haversine geofence verifier).
- [x] Build NestJS `LifecycleModule` (BullMQ `meet-lifecycle` queue & worker for reminders, `CHECKIN_OPEN`, `+10m` `AUTO_RELEASED`, `-10m` `QUIZ_ACTIVE`, `COMPLETED`).
- [x] Build NestJS `RealtimeGateway` (Socket.IO rooms for `map:live`, `meet:<id>`, `kiosk:<podId>`).
- [x] Implement Nuxt pages: `/kiosk/pod/:podId` (fullscreen rotating QR display) and `/meets/:id/live` (camera QR scanner via `html5-qrcode`, GPS check, real-time Shared Syllabus Checklist, pinned PDFs).
- **Verification Gate:** Tests verify valid/expired/tampered QR tokens, inside/outside geofence rejection, and automated BullMQ auto-release transitioning an unchecked meet to `AUTO_RELEASED` + deducting host reliability.

### Phase 5 - Crowd-Sourced Quiz, Peer Kudos, Web Push Notifications & Offline PWA Polish [COMPLETED]
- [x] Build NestJS `QuizModule` (anti-self-answer question assembly, submission grading, topic mastery summary, past archive endpoint, and `POST /meets/:id/kudos`).
- [x] Build NestJS `PushModule` (VAPID Web Push subscription storage + triggers for waitlist promotion, H-15m reminder, auto-release, quiz start).
- [x] Implement Nuxt pages: `/meets/:id/quiz` (Quizizz-style mobile quiz + results breakdown + Peer Kudos drawer), `/my-meets` (Confirmed, Waitlisted, Past Archive), `/profile` (Reliability Score, Kudos showcase & Push toggle).
- [x] Configure Workbox Service Worker runtime caching for opened PDFs & syllabus data + push notification click routing.
- **Verification Gate:** Unit tests verify self-authored MCQ exclusion and accurate scoring; Workbox runtimeCaching (`restudy-api-cache`, `restudy-pdf-cache`) and `/push-sw.js` bundled cleanly.

### Phase 6 - Campus Staff Admin Panel, Pilot Telemetry, Live Demo Video & End-to-End Verification [COMPLETED]
- [x] Build NestJS `AdminModule` (pod maintenance toggles, administrative blocks, course/syllabus CRUD, utilization/no-show analytics, CSV export) and `TelemetryModule`.
- [x] Implement Nuxt `/admin` dashboard (desktop-first tables, KPI cards, CSV export button).
- [x] Write Playwright E2E test suite covering the full Restudy journey (Host -> Join via MCQ -> Kiosk QR Check-in -> Archive -> Admin CSV export).
- [x] Produce a `<= 3-minute` narrated Live Platform Demo Video (`restudy-demo-presentation.mp4`) + Campus Club Quest Semifinal Proposal PDF (`restudy-semifinal-proposal.pdf`).
- [x] Write deployment & pilot runbook (`README.md`) with `.env.example`.
- **Verification Gate:** Full `pnpm build`, `pnpm typecheck`, `pnpm lint`, backend unit/integration suite (26/26 + 7/7 shared), and Playwright E2E suite passed.