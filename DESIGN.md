# Restudy Design Direction (Campus Club Quest v3.0)

Design Read: Reading this as a Reclub-structured community study coordination and live pod booking PWA infused with Duolingo tactile joy, bespoke Podo mascot illustrations, and responsive Web Audio micro-feedback, dial ENERGY 3 / RHYTHM 2 / MOTION 2.

## 1. Cross-Platform Benchmark Synthesis

Restudy merges community meetup ergonomics with playful study motivation into an original campus-pod brand:
- **Reclub (Community & Meetup Structure):** Course Study Clubs with Captains, Mentors, and Members; horizontal 7-day WIB schedule scroller; visual open-slot participant facepiles with dashed open circles (`+`); transparent Confirmed vs FIFO Waitlist roster tabs; and one-click invite sharing.
- **Duolingo (Tactile Joy, Mascot & Audio):** 3px to 4px pushable lip buttons that compress on press, bespoke flat-3D Podo the campus red-panda illustrations (`apps/web/public/illustrations/*.webp`), visible progress and reliability meters, and opt-in marimba-style Web Audio chimes (`useSoundEffects`).
- **Luma & Quizizz:** Perforated study-pass ticket silhouettes tied to the MCQ Entry Ticket gate, vibe presets (`Exam Drill`, `Homework Jam`, `Concept Review`, `Silent Sprint`), and energetic quiz states.

## 2. Verified WCAG AA Color System

Palette is built on two core colors (Electric Cobalt and Mint Emerald) plus one deliberate accent (Sunburst Gold) over Warm Notebook Cream / Midnight Arcade neutrals, paired with explicit occupancy status tokens.

### Light Mode Tokens
- Canvas: `#FFFDF7` (Warm Notebook Cream)
- Surface: `#FFFFFF`
- Recessed surface: `#F3EFE6`
- Card border & lip: `#CBD5E1`
- Control border: `#64748B` (4.76:1 against `#FFFFFF`)
- Primary ink: `#181D27` (16.60:1 against `#FFFDF7`, 16.88:1 against `#FFFFFF`)
- Secondary ink: `#475467` (7.56:1 against `#FFFDF7`, 6.70:1 against `#F3EFE6`)
- Core 1 (Electric Cobalt): `#1D4ED8` (`#FFFFFF` ink: 6.70:1), 3D lip `#1E3A8A`, tint `#DBEAFE` (`#1E3A8A` ink: 8.49:1)
- Core 2 (Mint Emerald): `#DCFCE7` (`#14532D` ink: 8.30:1), border `#16A34A`
- Deliberate Accent (Sunburst Gold): `#FACC15` (`#181D27` ink: 11.02:1), 3D lip `#CA8A04`, edge `#A16207`

### Dark Mode Tokens
- Canvas: `#131722` (Midnight Arcade)
- Surface: `#1C2232`
- Recessed surface: `#252D40`
- Card border: `#334155`, 3D lip `#0B0F19`
- Control border: `#64748B` (3.33:1 against `#1C2232`)
- Primary ink: `#F8FAFC` (17.11:1 against `#131722`)
- Secondary ink: `#CBD5E1` (10.68:1 against `#1C2232`, 9.26:1 against `#252D40`)
- Core 1 (Sky Cobalt): `#60A5FA` (`#0B1120` ink: 7.41:1), 3D lip `#2563EB`, tint `#1E3A8A` (`#DBEAFE` ink: 8.49:1)
- Core 2 (Mint Emerald): `#052E16` (`#BBF7D0` ink: 12.30:1), border `#22C55E`
- Deliberate Accent (Sunburst Gold): `#FDE047` (`#181D27` ink: 12.81:1), 3D lip `#CA8A04`, edge `#EAB308`

### Functional Pod Occupancy Tokens
- `AVAILABLE`: Light `#14532D` on `#DCFCE7` (8.30:1), Dark `#BBF7D0` on `#052E16` (12.30:1), solid `#16A34A` / `#22C55E` border.
- `GRACE_PERIOD`: Light `#78350F` on `#FEF3C7` (8.15:1), Dark `#FDE68A` on `#451A03` (12.03:1), dashed `#D97706` / `#F59E0B` border.
- `OCCUPIED`: Light `#7F1D1D` on `#FEE2E2` (8.20:1), Dark `#FECACA` on `#450A0A` (11.16:1), solid `#DC2626` / `#F87171` border.
- `MAINTENANCE` / `CLOSED`: Light `#334155` on `#E2E8F0` (8.40:1), Dark `#E2E8F0` on `#1E293B` (11.87:1), diagonal SVG hatch pattern.

## 3. Typography, Illustrations & Audio Rules
- **Display typeface (`Fredoka Variable`):** Playful, approachable geometric display headings and push-button labels balanced with crisp Reclub card grids.
- **Body typeface (`Plus Jakarta Sans Variable`):** High legibility for Indonesian course names, vibe labels, and roster details.
- **Technical monospace (`JetBrains Mono Variable`):** Strictly scoped to course codes (`IF2110`), pod identifiers (`POD-01`), NIMs, and `Asia/Jakarta` WIB time slots.
- **Bespoke Podo Illustrations (`apps/web/public/illustrations/*.webp`):** Generated offline with Meta `muse-image-1.0` (`hero-campus-club.webp`, `onboarding-clubs.webp`, `empty-feed-pod.webp`, `host-wizard-launch.webp`, `mcq-ticket-gate.webp`, `kudos-celebration.webp`) with explicit square `width`/`height` dimensions to preserve zero CLS and zero AI runtime calls.
- **Web Audio Micro-SFX (`useSoundEffects`):** Lightweight Web Audio marimba feedback on tab taps, MCQ ticket claims, waitlist joins, and sign-in/error states, controllable via the header/profile Sound toggle and automatically muted when `prefers-reduced-motion: reduce` is active.
