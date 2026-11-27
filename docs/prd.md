# Product Requirements Document (PRD) — Restudy

## 1. Document Metadata & Project Overview
- **Project Name:** Restudy — Course-Linked Peer Study Matching and Live Campus Room Booking
- **Team:** Vestorion (Rivaldi Gunawan Yusuf, Nawal Alhamid, Hella Dwi Pratiwi)
- **Case Theme:** Smarter Campus and Learning (GDG Bandung Institute of Technology)
- **Platform:** Mobile-First Progressive Web App (PWA)
- **Target Pilot Scope:** 1 Faculty Building, 8 Discussion Pods (`Pod 1` – `Pod 8`), operating hours `09:00` – `18:00` WIB (`Asia/Jakarta`), evaluated with 15 undergraduate students.
- **Release Mode:** v1.0 Pilot (100% deterministic, rule-based workflows; no AI/LLM runtime dependencies).

---

## 2. Problem Statement & Evidence
University students preparing for exams or course projects face three tightly coupled friction points:
1. **Partner Discovery & Psychological Safety:** Students coordinate ad-hoc study groups across fragmented chat groups. Many—especially freshmen and female students—hesitate to join open study calls without knowing group composition, study vibe, or academic goals.
2. **Fragmented Study Materials & Weak Accountability:** Past exam files and notes circulate via scattered links, and informal sessions frequently lack clear agendas or ways to verify comprehension afterward.
3. **Ghost Bookings & Blind Room Availability:** Campus discussion pods rely on separate manual reservation forms with no live occupancy status, causing booked pods to sit empty due to uncancelled no-shows.

**Observed Impact:** Students lose an estimated **30 to 45 minutes per study session** aligning peers, files, and room availability.

---

## 3. Goals, Non-Goals & Success Metrics

### 3.1 Product Goals
- Compress end-to-end group setup and room booking time to **under 3 minutes**.
- Eliminate double-bookings and significantly reduce unclaimed ghost reservations via mandatory physical check-in and 10-minute auto-release.
- Guarantee structured, outcome-verified study sessions through pinned syllabi, shared checklists, and peer-contributed quizzes.
- Provide verified comfort filters (`Girls Only`, `Silent Focus`, `Peer-Mentor Assisted`) to increase student participation confidence.

### 3.2 Non-Goals (Out of Scope for v1.0 Pilot)
- AI-generated quizzes, AI summaries, or LLM matching recommendations.
- Real-time chat/voice/video calling inside lobbies (intentionally excluded to prevent chat fragmentation; collaboration happens via syllabus checklists and pinned materials).
- Multi-building campus integration or live production University SSO integration (mock Campus SSO with verified role/gender attributes is used for pilot testing).
- Native iOS/Android App Store binaries (delivered exclusively as an installable PWA).

### 3.3 Pilot Success Metrics (KPIs)
| Metric | Target | Measurement Source |
| :--- | :--- | :--- |
| Median Time to Host a Study Meet | `< 180 seconds` (3 min) | System telemetry (`host_wizard_started` -> `meet_created`) |
| Median Time to Join a Study Meet (incl. MCQ) | `< 180 seconds` (3 min) | System telemetry (`join_modal_opened` -> `seat_claimed`) |
| Double-Booking Incidents | `0` | PostgreSQL exclusion constraint enforcement |
| Unclaimed Ghost Pod Duration | `<= 10 minutes` max | BullMQ auto-release job audit logs |
| Post-Session Quiz Completion Rate | `>= 80%` of checked-in users | Quiz submission logs |
| Pilot Usability Score (15 students) | `>= 4.0 / 5.0` | Post-pilot usability testing & CSV logs |

---

## 4. User Personas & Role Permissions Matrix

Restudy adopts Reclub-inspired community tiers mapped cleanly to campus academic life:
- **Platform Roles:** `STUDENT` (Study Member), `CLUB_LEADER` (Course Club Captain), `PEER_MENTOR` (Verified Tutor / Coach), `CAMPUS_STAFF` (Venue & Facility Admin), plus `KIOSK`.
- **Per-Course Club Roles:** Each membership in `user_courses` carries a club role (`CAPTAIN`, `MENTOR`, or `MEMBER`) displayed publicly alongside course club rosters without leaking private fields.

| Capability | `STUDENT` | `CLUB_LEADER` | `PEER_MENTOR` | `CAMPUS_STAFF` | `KIOSK` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Sign in via Campus SSO & join Course Study Clubs | Yes | Yes | Yes | Yes | Device Token |
| Browse Course Clubs, 7-Day Schedule & Live 8-Pod Map | Yes | Yes | Yes | Yes | Single Pod View |
| Host a Study Meet & upload/pin PDFs | Yes | Yes | Yes | Optional | No |
| Mark a Study Meet as Official Club Meet | No | Yes | Yes | No | No |
| Apply `PEER_MENTOR_ASSISTED` tag when hosting | No | No | Yes | No | No |
| Create/Join `GIRLS_ONLY` Study Meet | Female-verified only | Female-verified only | Female-verified only | View only | No |
| Claim Seat / Join Waitlist (via MCQ Ticket) | Yes | Yes | Yes | No | No |
| Scan Dynamic QR Check-In + Geolocation | Yes | Yes | Yes | No | Displays QR |
| Toggle Shared Syllabus Checklist, Take Quiz & Send Kudos | Checked-in only | Checked-in only | Checked-in only | Read-only | No |
| Block/Unblock Pods (Maintenance / Class Use) | No | No | No | Yes | Displays status |
| Manage Course Catalog, Clubs & Syllabus Topics | No | No | No | Yes | No |
| View Utilization, No-Show Analytics & CSV Export | No | No | No | Yes | No |

---

## 5. Functional Requirements

### FR-01: Authentication, Campus Profile & Onboarding
- Users sign in via Campus Account (Mock SSO for pilot using `.ac.id` email + password or quick-switch demo accounts in dev/pilot mode).
- Each user account carries server-trusted attributes: `nim` (student ID), `full_name`, `role` (`STUDENT`, `PEER_MENTOR`, `CAMPUS_STAFF`), `gender` (`FEMALE`, `MALE`, `UNSPECIFIED`), `reliability_score` (default `100`), and `booking_cooldown_until`.
- First-time login prompts `/onboarding` to pick active enrolled courses for the current semester, personalizing the default Explore feed.

### FR-02: Live 8-Pod Campus Room Map (`/rooms`)
- Displays an interactive floor plan of 1 Faculty Building containing **8 Discussion Pods** (`Pod 1` – `Pod 8`) with a quick toggle to **List View**.
- Real-time pod color status (pushed over WebSocket):
  - **Green (`AVAILABLE`):** Open for immediate or upcoming booking.
  - **Yellow (`GRACE_PERIOD`):** Session scheduled, within 10-minute check-in window, nobody checked in yet (potential auto-release soon).
  - **Red (`OCCUPIED`):** Active checked-in session in progress.
  - **Gray (`MAINTENANCE` / `CLOSED`):** Blocked by Campus Staff or outside `09:00` – `18:00` WIB operating hours.
- Selecting an available pod opens the Host Wizard prefilled with that pod; selecting an occupied/grace-period pod opens its active Study Meet preview.

### FR-03: 3-Step Host Study Meet Wizard (`/host`)
- Designed like Reclub's fast meet creator for completion in under 3 minutes:
  - **Step 1 (Room & Time):** Select Pod (`1-8`), date via 7-day WIB selector, slot duration (`60`, `90`, or `120` minutes), and contiguous 30-min start time within `09:00` to `18:00` WIB. Overlapping slots are visually disabled and strictly blocked at DB level.
  - **Step 2 (Course Club, Vibe & Materials):** Select Course Club (e.g., `IF2110 Algo & Data Structures Club`), pick a Study Vibe Preset (`Exam Drill`, `Homework Jam`, `Concept Review`, `Silent Sprint`), check 1 to 5 target Syllabus Topics, and upload/pin up to 3 study files (PDF, max `10 MB` each) or external `https://` links.
  - **Step 3 (Seats, Comfort Filters & Seed MCQ):** Set seat limit (min `2`, max = pod capacity), toggle Comfort Filters (`GIRLS_ONLY`, `SILENT_FOCUS`, `PEER_MENTOR_ASSISTED`), optionally mark Official Club Meet (if `CLUB_LEADER` or `PEER_MENTOR`), and submit 1 initial MCQ to seed the quiz pool.
- Host automatically occupies Seat #1.

### FR-04: Reclub-Style Club & Lobby Discovery (`/`)
- Displays an interactive **Course Study Clubs Strip** (`IF2110` .. `MA1101` club titles, member counts, active sessions, and Club Captains) plus a **7-Day WIB Horizontal Date Strip** (`All Days`, `Today`, `Tomorrow`, +5 days) and quick-toggle chips (`Open Seats Only`, `Official Club Meet`, `Comfort Filters`).
- Each Meet card renders scannable Reclub visual open-slot seat circles (confirmed participant initials + dashed `+` empty circles + clear open seat / waitlist count), vibe preset, course club tag, pod badge, and WIB time slot.
- `GIRLS_ONLY` lobbies remain visible or filterable, but non-eligible users see a disabled action state with a clear explanation ("Restricted to verified female students").

### FR-05: Reclub Roster Lineup, Ticket-to-Join (MCQ Gate) & Smart Waitlist (`/meets/:id`)
- Displays a structured Reclub-style two-tab **Live Roster (`Confirmed` vs `Waitlist #1..N`)**, one-click **Share Invite** formatting for WhatsApp/LINE campus groups, transparent **Free Cancel Cutoff (H-30m)** notice, and interactive dashed open-seat slots.
- Clicking **Claim Seat** or **Join Waitlist** (or any dashed open-seat slot) opens the **MCQ Entry Ticket Modal**.
- User must review pinned syllabus/PDFs and submit **1 Multiple-Choice Question**:
  - `question_text` (min 15 chars, max 500 chars)
  - 4 distinct options (`A`, `B`, `C`, `D`)
  - `correct_option` (`A` | `B` | `C` | `D`)
  - `explanation` (optional, max 300 chars)
  - Linked `syllabus_topic_id`
- Submitting atomically locks a seat (or appends to FIFO waitlist if full) inside a database transaction (`SELECT ... FOR UPDATE`).
- **Waitlist Auto-Promotion:** If a confirmed participant cancels, the highest-priority eligible waitlisted user is automatically promoted inside an ACID transaction (with Web Push alert in Phase 5).

### FR-06: Dynamic QR Check-In, Geolocation & 10-Minute Auto-Release
- **Room Kiosk (`/kiosk/pod/:podId`):** Displays pod name, current meet info, countdown timer, and a **Dynamic Rotating QR Code** refreshing every `30 seconds` (HMAC-SHA256 time-stepped token).
- **Fallback Mode:** If a pod lacks a physical tablet during pilot, the Host can open a "Host Room QR" view only after passing GPS verification inside the building.
- **Check-In Flow (`/meets/:id/live`):**
  - Check-in opens `5 minutes` before `start_time` and closes strictly at `start_time + 10 minutes`.
  - Attendee scans the rotating QR using the PWA camera.
  - Frontend reads browser Geolocation (`lat`, `lng`, `accuracy`) and sends `{ token, lat, lng, accuracy }` to backend.
  - Backend validates: (1) user is a confirmed participant, (2) token matches current or +/-1 time step for that exact pod, (3) Haversine distance from Faculty Building coordinates `<= MAX_CHECKIN_RADIUS_METERS` (default `150m`, configurable for indoor GPS drift).
- **10-Minute Auto-Release Rule:**
  - At `start_time + 10 minutes`, if **zero** participants have checked in, the system automatically transitions the meet to `AUTO_RELEASED`.
  - Pod immediately becomes `AVAILABLE` on the Live Map.
  - Host's `reliability_score` decreases by `15` points; if score `< 70` (or after 2 consecutive no-shows), host receives a `24-hour` hosting cooldown.
  - All participants and users watching that pod receive a real-time socket update + Web Push alert.

### FR-07: Active Session Hub & Shared Syllabus Checklist (`/meets/:id/live`)
- Accessible to all confirmed participants; interactive controls unlock once checked in.
- **Header:** Live session countdown timer showing time remaining until Quiz phase (`end_time - 10m`) and session end.
- **Shared Syllabus Checklist:** Real-time synced list of selected syllabus topics. Any checked-in participant can toggle completion; updates persist to DB and broadcast to all attendees via Socket.IO.
- **Pinned Materials Tab:** View/download attached PDFs, cached by PWA Service Worker for offline access during spotty campus Wi-Fi.
- **Attendance Roster:** Shows check-in badges (Checked In vs Pending) without leaking private student contact details.

### FR-08: Final 10-Minute Crowd-Sourced Quiz & Peer Kudos (`/meets/:id/quiz`)
- Automatically transitions meet status to `QUIZ_ACTIVE` at `end_time - 10 minutes` (Host can also trigger manually up to `15 minutes` before `end_time`).
- Checked-in participants receive a prompt/banner to enter the quiz.
- **Question Pool Rules:**
  - Includes all MCQs submitted by participants of that Study Meet.
  - **Anti-Self-Answer Rule:** Excludes the participant's own authored question (unless the session only has 1 total question).
  - Questions are shuffled deterministically per user.
- **Completion, Peer Kudos & Archive:** Displays score (`X / Y` and percentage), per-topic breakdown, explanations, and Reclub-inspired deterministic Peer Kudos awards (`CLEAR_EXPLAINER`, `GREAT_MCQ`, `ON_TIME_HERO`) displayed on user profiles. Saved permanently in `/my-meets` (Past Sessions) as a study archive.

### FR-09: Campus Staff Admin Dashboard (`/admin`)
- **Pod Management:** View all 8 pods, toggle `MAINTENANCE` lock, or create recurring/one-off administrative room blocks (e.g., exam supervision, faculty event).
- **Course & Syllabus Manager:** CRUD operations for Courses and their ordered Syllabus Topics.
- **Analytics & Pilot Telemetry:** View daily occupancy rate, total completed sessions, no-show & auto-release rate, average quiz comprehension score, and median setup time.
- **CSV Export:** One-click export of anonymized session logs, check-in timestamps, and quiz scores for the 15-student usability evaluation.

### FR-10: Live Platform Demo Video (Phase 6 Launch Deliverable)
- Produce a crisp, professional narrated video walkthrough (`<= 180 seconds` / 3 minutes max) captured directly from live Restudy browser pages (`/login`, `/onboarding`, `/`, `/rooms`, `/host`, `/meets/:id`, `/meets/:id/live`, `/meets/:id/quiz`, `/admin`), accompanied by a cheerful characterful voiceover matching Restudy's Podo Campus Club theme.

---

## 6. UX, Navigation & Page Architecture

| Route | Screen Name | Real-World UX Reference | Primary Purpose |
| :--- | :--- | :--- | :--- |
| `/login` | Campus Sign-In | Duolingo + Notion | Fast 1-click campus login with Podo mascot welcome |
| `/onboarding` | Course Clubs Picker | Reclub + Duolingo | Join Course Study Clubs for the semester |
| `/` | Explore Clubs & Lobbies | Reclub + Duolingo | Browse clubs, 7-day WIB strip, open-slot facepiles |
| `/rooms` | Live Campus Room Map | WeWork + Tabletop Board | Visual 8-pod occupancy floor plan + list |
| `/host` | Host Study Meet Wizard | Reclub Meet Creator | 3-step session, vibe preset, and room booking (< 3 min) |
| `/meets/:id` | Lobby Roster & MCQ Gate | Reclub Roster + Duolingo | Confirmed/Waitlist lineup, share invite, MCQ ticket gate |
| `/meets/:id/live` | Active Session Hub | Forest + Notion Checklist | QR scan check-in, checklist, pinned PDFs |
| `/meets/:id/quiz` | Post-Session Quiz & Kudos | Quizizz + Reclub Kudos | Final 10-min comprehension quiz + Peer Kudos awards |
| `/my-meets` | My Meets & Archive | Reclub Activity + Strava | Confirmed, waitlisted, past quiz archive |
| `/profile` | Profile, Shield & Kudos | Duolingo + Reclub Profile | Reliability score, kudos counters, sound & theme toggles |
| `/kiosk/pod/:podId` | Room Kiosk Display | Envoy / Robin Tablet | Fullscreen pod status & rotating QR code |
| `/admin` | Campus Staff Panel | Linear / Retool Admin | Pod blocks, courses, analytics, CSV export |

**Navigation Shell:**
- **Mobile (`< 768px`):** Fixed Bottom Navigation Bar with 5 tabs: `Explore`, `Rooms`, `[+] Host` (prominent center button), `My Meets`, `Profile`.
- **Desktop (`>= 768px`):** Collapsible Left Sidebar with the same destinations plus `Staff Admin` (visible only to `CAMPUS_STAFF`).

---

## 7. Business Rules, Edge Cases & Anti-Abuse Invariants
1. **Strict Single-Booking Per User Time Slot:** A student cannot be a confirmed participant in two overlapping active Study Meets simultaneously.
2. **Minimum Attendance Threshold:** A meet stays active if at least `1` confirmed participant checks in within 10 minutes (recommended: Host checks in; if Host no-shows but another member checks in, pod stays occupied, while Host still receives a `-10` reliability penalty for no-show).
3. **Host Cancellation Grace Rule:** Cancelling more than `30 minutes` before `start_time` incurs zero penalty; cancelling within `30 minutes` incurs a `-5` reliability penalty.
4. **Indoor GPS Drift Handling:** Campus library/faculty buildings often cause GPS inaccuracy. Backend accepts coordinates if `haversineDistance(user, building) <= MAX_RADIUS + min(reportedAccuracy, 50m)`, and logs raw distance + accuracy for audit. A `DEV_BYPASS_GEO=true` env flag is supported strictly in non-production environments.
5. **File Upload Security:** Accept only `application/pdf` verified via magic bytes (`%PDF-`) and file size `<= 10 MB`. Sanitize filenames before storing in MinIO/S3.

---

## 8. Non-Functional Requirements
- **PWA Compliance:** Installable manifest, custom app icons, Service Worker caching for app shell and opened PDFs, and VAPID Web Push notifications.
- **Timezone Consistency:** All database timestamps stored as `TIMESTAMPTZ` (UTC). All UI schedules, operating-hour validations (`09:00` – `18:00`), and CSV exports render in `Asia/Jakarta` (WIB).
- **Concurrency Safety:** Room double-booking prevented via PostgreSQL `EXCLUDE USING gist`; seat overbooking prevented via `SELECT ... FOR UPDATE` inside ACID transactions.
- **Latency Targets:** REST API `p95 < 250ms`; WebSocket room/checklist broadcast `< 500ms`.