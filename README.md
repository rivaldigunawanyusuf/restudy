# Restudy

Course-Linked Peer Study Matching and Live Campus Discussion Pod Booking PWA.

Restudy blends Reclub-inspired community club workflows with tactile, high-contrast Campus Club Quest UI across four user archetypes: Study Member (`STUDENT`), Club Captain (`CLUB_LEADER`), Peer Mentor (`PEER_MENTOR`), and Venue Admin (`CAMPUS_STAFF`).

## Architecture & Workspace Layout

```text
apps/
  api/              NestJS REST + Socket.IO (/ws) + Drizzle ORM + BullMQ + MinIO S3 + Web Push
  web/              Nuxt 3 + Tailwind CSS + Pinia + Workbox PWA (Asia/Jakarta WIB display)
packages/
  shared/           Zod DTOs, TypeScript contracts, Haversine geofence, HMAC QR, WIB time helpers
scripts/
  generate-illustrations.mjs   Generates flat-3D Podo mascot WebP artwork into apps/web/public/
  produce-demo-video.mjs       Captures live Chrome walkthroughs with Indonesian voiceover & BGM
```

## Core Invariants

- **PostgreSQL Overlap Prevention:** Active meets (`SCHEDULED`, `CHECKIN_OPEN`, `ACTIVE`, `QUIZ_ACTIVE`) enforce a `btree_gist` exclusion constraint (`no_overlapping_active_meets`) so pod double-booking is impossible at the database layer.
- **ACID Seat & Waitlist Locking:** Seat claims and host/member cancellations execute inside `SELECT ... FOR UPDATE` transactions with automatic FIFO waitlist promotion.
- **1-MCQ Entry Gate & Anti-Self-Answer Guard:** Joining any meet requires contributing 1 course-aligned MCQ. The final 10-minute quiz automatically excludes self-authored MCQs (`author_id != viewer_id`) and reveals explanations only after submission.
- **Physical Verification:** Pod kiosks rotate signed HMAC-SHA256 QR tokens (`RST1`) every 30 seconds, paired with client geolocation verified inside Labtek V's 150m (+50m accuracy buffer) geofence.
- **BullMQ Lifecycle:** Automated jobs schedule H-15m Web Push reminders, H-5m check-in opening, H+10m empty-pod auto-release with host reliability penalties, final 10-minute quiz launch, and completion archival.
- **Privacy & PII-Free Export:** Public rosters never expose emails, NIMs, or gender attributes, and staff CSV telemetry exports hash user identifiers.

## Quickstart

### Prerequisites

- Node.js 22+ and `pnpm` 11+
- PostgreSQL 16 (`restudy_dev` and `restudy_test` databases with `btree_gist`)
- Redis 7+
- MinIO running on `localhost:9000` (bucket `restudy-materials`)

### Setup & Run

```bash
cp .env.example .env
pnpm install
pnpm --filter @restudy/shared build
pnpm --filter api db:migrate
pnpm --filter api db:seed

# Development servers
pnpm --filter api dev     # http://localhost:4000 (REST + Socket.IO /ws)
pnpm --filter web dev     # http://localhost:3000
```

## Demo Accounts

All seeded accounts share the demo password `Password123!`:

| Persona | Email | Role | Highlights |
| :--- | :--- | :--- | :--- |
| Study Member | `rivaldi.yusuf@std.itb.ac.id` | `STUDENT` | Confirmed member with quiz archive & Peer Kudos |
| New Onboarding Student | `hana.kartika@std.itb.ac.id` | `STUDENT` | Zero clubs joined (redirects to `/onboarding`) |
| Club Captain | `alya.rahma@std.itb.ac.id` | `CLUB_LEADER` | Leads Discrete Logic Club, can feature club meets |
| Peer Mentor | `mentor.laras@itb.ac.id` | `PEER_MENTOR` | Eligible to host `PEER_MENTOR_ASSISTED` sessions |
| Venue Admin | `staff.labtek@itb.ac.id` | `CAMPUS_STAFF` | Accesses `/admin` pod locks, blocks, and CSV export |

## Testing & Quality Gates

```bash
pnpm --filter @restudy/shared build && pnpm --filter @restudy/shared test
pnpm lint
pnpm typecheck
pnpm test
pnpm build
npx playwright test
```
