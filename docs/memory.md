# RESTUDY PROJECT MEMORY & HANDOFF LEDGER

> **Purpose:** This file is the single source of truth for cross-session and multi-model handoffs. Every AI model resuming work on Restudy MUST read `docs/memory.md` and `docs/plan.md` first before making any edits.

---

## 1. Current Status Snapshot
- **Last Completed Phase:** `Phase 6 — ALL PHASES COMPLETE (Phases 1 to 6 + Semifinal Video & Proposal PDF)`
- **Next Scheduled Phase:** `None (v1.0 Pilot Implementation & Semifinal Deliverables Complete)`
- **Overall Health:** Green (`pnpm lint`, `pnpm typecheck`, `pnpm test` [33 total: 7 shared + 26 API], `pnpm build`, Playwright Chrome E2E, Lighthouse Accessibility 100 on `/`, `/host`, `/meets/:id`, `/login`, `/kiosk/pod/...`)
- **Last Updated:** 2026-11-30 23:45 (WIB)

---

## 2. Locked Architectural Decisions (ADRs)
Do NOT reverse these decisions without explicit human owner approval:

- **ADR-001 (Monorepo & Stack):** Use `pnpm` workspace monorepo with `apps/web` (Nuxt 3 + `@vite-pwa/nuxt` + Tailwind CSS + Pinia), `apps/api` (NestJS + Drizzle ORM + Socket.IO + BullMQ), and `packages/shared` (Zod + TS types + pure utils).
- **ADR-002 (Database Concurrency & Double-Booking Prevention):** Use PostgreSQL 16 with `btree_gist` exclusion constraint (`no_overlapping_active_meets`) on `study_meets(pod_id, tstzrange(start_time, end_time, '[)'))` for active statuses. Use `SELECT ... FOR UPDATE` inside ACID transactions for seat claiming & waitlist promotion.
- **ADR-003 (Precision Scheduling):** Use Redis 7 + BullMQ delayed jobs (`meet-lifecycle` queue) instead of polling cron jobs for H-15m reminders, `start - 5m` check-in open, `start + 10m` auto-release, `end - 10m` quiz trigger, and `end` completion.
- **ADR-004 (Anti-Ghost QR & Geofencing):** Rotating QR tokens use HMAC-SHA256 with `30-second` time steps (`RST1:<podId>:<step>:<sig>`) accepting +/- 1 step tolerance. Browser Geolocation validated via Haversine against building coordinates with `150m` default radius + up to `50m` reported accuracy buffer (`DEV_BYPASS_GEO=true` allowed only outside production).
- **ADR-005 (Rule-Based v1.0 Pilot):** Zero AI/LLM integrations in v1.0 runtime. Matching, comfort filters, checklists, Peer Kudos, and crowd-sourced quizzes are 100% deterministic. Offline image generation (`scripts/generate-illustrations.mjs` using Meta `muse-image-1.0`) is strictly a build-time asset script writing static `.webp` files.
- **ADR-006 (Timezone Policy):** Store all timestamps in PostgreSQL as UTC `TIMESTAMPTZ`. Validate campus operating hours (`09:00` to `18:00`) and render all schedules in `Asia/Jakarta` (WIB).
- **ADR-007 (Privacy & Comfort Filter Enforcement):** Comfort filters (`GIRLS_ONLY`, `PEER_MENTOR_ASSISTED`) are strictly enforced server-side against verified campus profile attributes (`gender`, `role`); raw sensitive user fields (`gender`, `email`, `nim`) are never leaked in public lobby or roster responses (`rosterPreview`, `confirmedRoster`, `waitlistRoster`, `leaders`).
- **ADR-008 (Quiz Anti-Self-Answer Rule):** Exclude a participant's own submitted MCQ during their post-session quiz (`author_id != viewer_id`).
- **ADR-009 (Storage):** Use S3-compatible MinIO locally (via Docker Compose or local Homebrew binary) and Cloudflare R2 in production for pinned PDF files (`application/pdf` magic-byte verified, max `10 MB`).
- **ADR-010 (Isomorphic Shared Package & Local Runtime Compatibility):** Keep `@restudy/shared` free of `node:*` imports (using WebCrypto `SubtleCrypto` for HMAC-SHA256 and pure UTC+7 math for WIB helpers) and bundle ESM+CJS+DTS via `tsup` so both NestJS (CommonJS) and Nuxt 3 (browser ESM) share identical validation, geo, QR, and time utilities. Maintain `infra/docker-compose.yml` for containerized workflows while supporting local Homebrew PostgreSQL 16, Redis, and MinIO on macOS hosts without Docker.
- **ADR-011 (pnpm v11 Workspace Build Allowlist):** Use `allowBuilds` in `pnpm-workspace.yaml` (`@nestjs/core`, `@parcel/watcher`, `@swc/core`, `esbuild`, `msgpackr-extract`, `unrs-resolver`, `vue-demi`) to satisfy pnpm v11's strict build-script policy.
- **ADR-012 (Campus Club Quest Design System v3.0 & Accessible Theme Architecture):** Documented in `DESIGN.md`. Blends Reclub community layout ergonomics (Course Study Clubs, 7-day WIB scroller, open-slot facepiles, Confirmed vs Waitlist tabs) with Duolingo tactile joy (3px to 4px pushable lip buttons, original mascot Podo flat-3D `.webp` illustrations, Web Audio marimba SFX via `useSoundEffects`), maintaining Light/Dark WCAG AA contrast and Lighthouse Accessibility 100.
- **ADR-013 (Reclub Community Roles, Peer Kudos & Semifinal Deliverables):** Extended `user_role` with `CLUB_LEADER` (Club Captain), added `club_member_role` (`CAPTAIN`, `MENTOR`, `MEMBER`), `study_meets.vibe_preset` & `is_club_featured`, and `meet_kudos` (`CLEAR_EXPLAINER`, `GREAT_MCQ`, `ON_TIME_HERO`). Added automated Semifinal Presentation Video (`scripts/produce-demo-video.mjs` + `scripts/mix_demo_video.py`) and Semifinal Proposal PDF generator (`scripts/generate-proposal-pdf.mjs`) outputting directly to `~/Documents/`.

---

## 3. Implemented Inventory
- **Documentation & Media Scripts:**
  - `docs/prd.md`, `docs/plan.md`, `docs/memory.md`, `DESIGN.md`, `README.md`, `playwright.config.ts`.
  - `scripts/generate-illustrations.mjs`: generated 6 Podo `.webp` illustrations in `apps/web/public/illustrations/` using `META_API_KEY` from `.env` (key omitted from `.env.example` and docs).
  - `scripts/mix_demo_video.py` & `scripts/produce-demo-video.mjs`: generates `/Users/rivaldigunawanyusuf/Documents/restudy-demo-presentation.mp4` (`<= 180s`, `1920x1080` H.264/AAC, English Semifinal Rubric voiceover + synced subtitles + marimba BGM).
  - `scripts/generate-proposal-pdf.mjs`: generates `/Users/rivaldigunawanyusuf/Documents/restudy-semifinal-proposal.pdf` (6-page A4 Campus Club Quest proposal with live screenshots and SVG architecture).
  - `apps/api/src/db/demo-video-fixture.ts`: ephemeral showcase seeder & cleanup helper for live recording and screenshots.
- **Shared Package (`packages/shared`, `@restudy/shared`):**
  - `src/enums.ts`, `src/events.ts`, `src/geo.ts`, `src/qr.ts`, `src/time.ts` (accepts `Date | string` inputs), `src/schemas.ts`, `src/types.ts` (Phases 1 to 6 DTOs, Zod schemas, Socket.IO payloads, Admin Analytics & Archive types).
- **Database Schema, Migrations & Seed (`apps/api/src/db/`):**
  - `schema.ts`, `drizzle/0000_polite_brood.sql`, `drizzle/0001_btree_gist_and_exclusion.sql`, `drizzle/0002_reclub_clubs_and_kudos.sql`.
  - `seed.ts`: 1 building (Labtek V), 8 pods, 5 Course Study Clubs (`IF2110` to `MA1101`, 35 syllabus topics), 18 users, 3 upcoming study meets (`meetUuid(1..3)`), plus historical completed session (`meetUuid(4)`) with checked-in members, 3 MCQs, 2 `quiz_attempts`, `quiz_answers`, kudos, and `telemetry_events`.
- **Backend Modules (`apps/api/src/`):**
  - `AuthModule`, `UsersModule`, `CoursesModule`, `PodsModule`, `StorageModule`, `HealthModule`.
  - `MeetsModule`: transactional meet creation, `FOR UPDATE` seat/waitlist claim & FIFO promotion, H-30m cancel rule, MinIO PDF upload/download, wired to `LifecycleService`, `RealtimeGateway`, and `PushService`.
  - `RealtimeGateway` (`/ws`): Socket.IO rooms `map:live`, `meet:<id>`, `kiosk:<podId>`, 2-second kiosk QR check interval emitting `kiosk:qr_rotated`.
  - `KioskModule`: `GET /api/v1/kiosk/demo-links`, `GET /api/v1/kiosk/pods/:podId/state`.
  - `CheckinModule`: `GET /api/v1/meets/:id/host-qr`, `POST /api/v1/meets/:id/checkin` (rotating QR +/- 1 step + Haversine geofence + `ACTIVE` transition), `PATCH /api/v1/meets/:id/checklist/:itemId`.
  - `LifecycleModule` (`meet-lifecycle` queue): `remind-15m`, `open-checkin`, `auto-release-check` (`-15` reliability penalty + 24h cooldown at `< 70` or `>= 2` consecutive no-shows), `start-quiz`, `complete-meet`.
  - `PushModule`: auto-generates runtime VAPID ECDSA P-256 keys when env has placeholders; `GET /push/vapid-public-key`, `GET /push/status`, `POST /push/subscribe`, `DELETE /push/subscribe`.
  - `QuizModule`: `POST /meets/:id/quiz/trigger`, `GET /meets/:id/quiz`, `POST /meets/:id/quiz/submit`, `POST /meets/:id/kudos`, `GET /users/me/archive`.
  - `TelemetryModule`: `POST /telemetry/events`.
  - `AdminModule` (`@Roles(UserRole.CAMPUS_STAFF)`): `PATCH /admin/pods/:id/maintenance`, `GET/POST /admin/pods/:id/blocks`, `DELETE /admin/blocks/:blockId`, `POST /admin/courses`, `POST /admin/courses/:id/syllabus`, `GET /admin/analytics`, `GET /admin/export/csv` (anonymized PII-free CSV).
- **Frontend PWA (`apps/web/`):**
  - Pages: `/login`, `/onboarding`, `/`, `/rooms`, `/host`, `/meets/:id`, `/meets/:id/live`, `/meets/:id/quiz`, `/kiosk/pod/:podId`, `/my-meets` (Confirmed, Waitlisted, Past Archive), `/profile` (Reliability Shield, Kudos badges, Clubs, SFX toggle, Appearance, VAPID Web Push toggle), `/admin` (KPIs, Maintenance locks, Pod blocks, Course/Syllabus manager, CSV export).
  - Offline & Push: `apps/web/public/push-sw.js` + Workbox `runtimeCaching` (`NetworkFirst` for `/api/v1/(courses|meets|users/me/archive)`, `CacheFirst` for `/restudy-materials/`).

---

## 4. Verification & Test Results
- **Shared Package (`packages/shared/test/shared.spec.ts`):** 7/7 unit tests passed.
- **API Unit & Integration Suites (`apps/api`, `vitest run --no-file-parallelism`):** 8 files, 26/26 tests passed (`phase1..6.integration.spec.ts` + `phase2.unit.spec.ts` + `phase5.unit.spec.ts`).
- **Workspace Static & Build Gates:**
  - `pnpm lint`: Passed (0 errors, 0 warnings).
  - `pnpm typecheck`: Passed (`@restudy/shared`, `api`, `web` `vue-tsc --noEmit`).
  - `pnpm build`: Passed for `@restudy/shared`, `api`, and `web` (incl. Workbox `sw.js`).
- **Playwright End-to-End Suite (`e2e/restudy.e2e.spec.ts`):** 1 passed (5.5s) covering Login -> Rooms -> Host Wizard -> 1-MCQ Ticket Claim -> Past Archive quiz review -> Kiosk Rotating QR -> Staff Admin PII-free CSV download.
- **Lighthouse Accessibility Scores:** 100 on `/`, `/host`, `/meets/:id`, `/login`, and `/kiosk/pod/...`.
- **Generated Deliverables (`~/Documents`):**
  - `/Users/rivaldigunawanyusuf/Documents/restudy-semifinal-proposal.pdf` (6-page A4 Campus Club Quest Semifinal Proposal).
  - `/Users/rivaldigunawanyusuf/Documents/restudy-demo-presentation.mp4` (1920x1080 30fps H.264/AAC English Semifinal Rubric presentation under 3 minutes).
