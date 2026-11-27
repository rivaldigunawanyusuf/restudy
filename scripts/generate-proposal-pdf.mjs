import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT_DIR = resolve(import.meta.dirname, '..');
const OUTPUT_PDF = resolve(process.env.HOME || '~', 'Documents', 'restudy-semifinal-proposal.pdf');

function fileDataUri(absPath, mimeType) {
  if (!existsSync(absPath)) return '';
  const b64 = readFileSync(absPath).toString('base64');
  return `data:${mimeType};base64,${b64}`;
}

function loadFontFaceCss() {
  const specs = [
    {
      family: 'Fredoka',
      file: join(ROOT_DIR, 'node_modules/@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2'),
      weight: '400 700',
    },
    {
      family: 'Plus Jakarta Sans',
      file: join(
        ROOT_DIR,
        'node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
      ),
      weight: '400 800',
    },
    {
      family: 'JetBrains Mono',
      file: join(
        ROOT_DIR,
        'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
      ),
      weight: '400 700',
    },
  ];
  return specs
    .filter((s) => existsSync(s.file))
    .map(
      (s) =>
        `@font-face{font-family:'${s.family}';src:url('${fileDataUri(s.file, 'font/woff2')}') format('woff2-variations');font-weight:${s.weight};font-style:normal;font-display:swap;}`,
    )
    .join('\n');
}

async function loginWithForm(page, email) {
  await page.goto('http://localhost:3000/login', { waitUntil: 'networkidle' });
  await page.getByLabel('Campus email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Password123!');
  await page.getByRole('button', { name: 'Sign in with Campus Account' }).click();
  await page.waitForURL('http://localhost:3000/');
}

async function logoutUser(page) {
  await page.goto('http://localhost:3000/profile', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL('http://localhost:3000/login');
}

async function captureLiveScreenshots() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 760 },
    geolocation: { latitude: -6.8906, longitude: 107.6105 },
    permissions: ['geolocation'],
  });
  try {
    const page = await context.newPage();

    await loginWithForm(page, 'rivaldi.yusuf@std.itb.ac.id');
    await page.waitForTimeout(700);
    const explorePng = await page.screenshot({ type: 'png' });

    await page.goto('http://localhost:3000/rooms', { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    const roomsPng = await page.screenshot({ type: 'png' });

    await page.goto(
      'http://localhost:3000/kiosk/pod/00000000-0000-4000-8100-000000000006?token=kiosk-token-pod-06',
      { waitUntil: 'networkidle' },
    );
    await page.waitForTimeout(700);
    const kioskPng = await page.screenshot({ type: 'png' });

    await logoutUser(page);
    await loginWithForm(page, 'staff.labtek@itb.ac.id');
    await page.goto('http://localhost:3000/admin', { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    const adminPng = await page.screenshot({ type: 'png' });

    return {
      explore: `data:image/png;base64,${explorePng.toString('base64')}`,
      rooms: `data:image/png;base64,${roomsPng.toString('base64')}`,
      kiosk: `data:image/png;base64,${kioskPng.toString('base64')}`,
      admin: `data:image/png;base64,${adminPng.toString('base64')}`,
    };
  } finally {
    await browser.close();
  }
}

function buildHtml(shots, fontCss) {
  const heroArt = fileDataUri(join(ROOT_DIR, 'apps/web/public/illustrations/hero-campus-club.webp'), 'image/webp');
  const onboardArt = fileDataUri(join(ROOT_DIR, 'apps/web/public/illustrations/onboarding-clubs.webp'), 'image/webp');
  const gateArt = fileDataUri(join(ROOT_DIR, 'apps/web/public/illustrations/mcq-ticket-gate.webp'), 'image/webp');
  const kudosArt = fileDataUri(join(ROOT_DIR, 'apps/web/public/illustrations/kudos-celebration.webp'), 'image/webp');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Restudy Semifinal Proposal · Team Vestorion</title>
<style>
${fontCss}
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  background: #FFFDF7;
  color: #181D27;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.sheet {
  width: 210mm;
  height: 297mm;
  padding: 12mm 14mm;
  background: #FFFDF7;
  page-break-after: always;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
}
.sheet:last-child { page-break-after: auto; }
.font-display { font-family: 'Fredoka', 'Plus Jakarta Sans', sans-serif; }
.font-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }

.topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 2px solid #CBD5E1;
  padding-bottom: 7px;
  margin-bottom: 10px;
}
.brand-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: #1D4ED8;
  color: #FFFFFF;
  border: 2px solid #1E3A8A;
  border-radius: 10px;
  padding: 4px 10px;
  font-family: 'Fredoka', sans-serif;
  font-size: 12px;
  font-weight: 700;
}
.rubric-tag {
  background: #FACC15;
  color: #181D27;
  border: 2px solid #A16207;
  border-radius: 8px;
  padding: 3px 9px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-weight: 700;
}

.card {
  background: #FFFFFF;
  border: 2px solid #CBD5E1;
  border-radius: 16px;
  box-shadow: 0 4px 0 #CBD5E1;
  padding: 12px 14px;
}
.card-cream {
  background: #F3EFE6;
  border: 2px solid #CBD5E1;
  border-radius: 14px;
  padding: 10px 12px;
}
.card-hero {
  background: linear-gradient(135deg, #1D4ED8 0%, #1E3A8A 100%);
  color: #FFFFFF;
  border: 2px solid #1E3A8A;
  box-shadow: 0 5px 0 #0F172A;
  border-radius: 20px;
  padding: 18px 20px;
}
.card-mint {
  background: #DCFCE7;
  border: 2px solid #16A34A;
  border-radius: 14px;
  padding: 11px 13px;
  color: #14532D;
}
.card-gold {
  background: #FEF3C7;
  border: 2px solid #D97706;
  border-radius: 14px;
  padding: 11px 13px;
  color: #78350F;
}

h1 { font-family: 'Fredoka', sans-serif; font-size: 30px; line-height: 1.12; font-weight: 700; }
h2 { font-family: 'Fredoka', sans-serif; font-size: 19px; line-height: 1.2; font-weight: 700; color: #181D27; margin-bottom: 6px; }
h3 { font-family: 'Fredoka', sans-serif; font-size: 13.5px; line-height: 1.25; font-weight: 700; color: #181D27; margin-bottom: 4px; }
p, li { font-size: 10.6px; line-height: 1.45; color: #334155; }
.small { font-size: 9.6px; line-height: 1.4; }
.muted { color: #475467; }

.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 9px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.stack { display: flex; flex-direction: column; gap: 9px; }

.kpi-num { font-family: 'Fredoka', sans-serif; font-size: 22px; font-weight: 700; color: #1D4ED8; line-height: 1.1; }
.kpi-label { font-size: 9.5px; font-weight: 700; color: #181D27; margin-top: 2px; }

table { width: 100%; border-collapse: collapse; font-size: 9.7px; }
th {
  background: #F3EFE6;
  color: #181D27;
  text-align: left;
  padding: 6px 8px;
  border-bottom: 2px solid #CBD5E1;
  font-family: 'Fredoka', sans-serif;
  font-size: 10px;
}
td { padding: 5.5px 8px; border-bottom: 1px solid #E2E8F0; color: #1E293B; vertical-align: top; }
.badge-yes {
  display: inline-block;
  background: #DCFCE7;
  color: #14532D;
  border: 1px solid #16A34A;
  border-radius: 6px;
  padding: 1px 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 8.8px;
  font-weight: 700;
}
.badge-no {
  display: inline-block;
  background: #FEE2E2;
  color: #7F1D1D;
  border: 1px solid #DC2626;
  border-radius: 6px;
  padding: 1px 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 8.8px;
  font-weight: 700;
}
.badge-blue {
  display: inline-block;
  background: #DBEAFE;
  color: #1E3A8A;
  border: 1px solid #1D4ED8;
  border-radius: 6px;
  padding: 1px 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 8.8px;
  font-weight: 700;
}

.shot-frame {
  border: 2px solid #CBD5E1;
  border-radius: 12px;
  overflow: hidden;
  background: #FFFFFF;
  box-shadow: 0 3px 0 #CBD5E1;
}
.shot-frame img { width: 100%; height: 48mm; object-fit: cover; object-position: top center; display: block; }
.shot-cap { padding: 5px 9px; background: #F3EFE6; border-top: 1px solid #CBD5E1; font-size: 9px; font-weight: 700; color: #181D27; }

.art-box {
  width: 68px;
  height: 68px;
  border-radius: 14px;
  border: 2px solid #CBD5E1;
  background: #FFFDF7;
  padding: 3px;
  flex-shrink: 0;
}
.art-box img { width: 100%; height: 100%; object-fit: cover; border-radius: 10px; }

.footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1.5px solid #CBD5E1;
  padding-top: 6px;
  margin-top: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  color: #475467;
}
ul.clean { padding-left: 15px; }
ul.clean li { margin-bottom: 3px; }
</style>
</head>
<body>

<!-- PAGE 1: COVER & EXECUTIVE SUMMARY -->
<section class="sheet">
  <div class="topbar">
    <span class="brand-pill">RESTUDY PWA · CAMPUS CLUB QUEST v1.0</span>
    <span class="rubric-tag">SEMIFINAL PROPOSAL · TEAM VESTORION</span>
  </div>

  <div class="stack" style="flex:1; justify-content:space-between;">
    <div class="card-hero" style="display:flex; gap:18px; align-items:center;">
      <div style="flex:1;">
        <span style="display:inline-block; background:#FACC15; color:#181D27; border-radius:8px; padding:3px 9px; font-family:'JetBrains Mono',monospace; font-size:10px; font-weight:700; margin-bottom:9px;">
          CASE: SMARTER CAMPUS AND LEARNING · GDG BANDUNG INSTITUTE OF TECHNOLOGY
        </span>
        <h1 style="color:#FFFFFF; margin-bottom:8px;">Restudy: Course-Linked Peer Study Matching &amp; Live Campus Pod Booking</h1>
        <p style="color:#E0E7FF; font-size:11.2px;">
          Eliminating 30 to 45 minutes of fragmented study coordination and ghost room bookings at Labtek V through deterministic matching, 1-MCQ ticket gates, 30-second rotating kiosk QR check-in, and BullMQ auto-release.
        </p>
      </div>
      ${heroArt ? `<div style="width:128px; height:128px; border-radius:20px; border:3px solid #FACC15; background:#FFFDF7; padding:4px; flex-shrink:0;"><img src="${heroArt}" alt="Restudy mascot Podo" style="width:100%; height:100%; object-fit:cover; border-radius:14px;"></div>` : ''}
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>Team Vestorion · Members &amp; Ownership</h3>
        <ul class="clean">
          <li><strong>Rivaldi Gunawan Yusuf:</strong> System Architect, Backend Concurrency (<span class="font-mono">btree_gist</span>, BullMQ, Socket.IO), Verification.</li>
          <li><strong>Nawal Alhamid:</strong> Product Lead, Reclub x Duolingo UX System, Accessibility &amp; Quiz Flow.</li>
          <li><strong>Hella Dwi Pratiwi:</strong> Frontend PWA Engineer, Live Pod SVG Map, Workbox Caching &amp; Field Validation.</li>
        </ul>
      </div>
      <div class="card">
        <h3>Target Pilot Deployment Scope</h3>
        <ul class="clean">
          <li><strong>Campus Site:</strong> Gedung Labtek V (School of Electrical Engineering &amp; Informatics, ITB).</li>
          <li><strong>Physical Rooms:</strong> 8 Discussion Pods (<span class="font-mono">POD-01</span> to <span class="font-mono">POD-08</span>, capacities 4 to 6 seats, 09:00 to 18:00 WIB).</li>
          <li><strong>Pilot Cohort:</strong> 15 undergraduate students across 5 core STEI &amp; FMIPA courses (<span class="font-mono">IF2110</span> to <span class="font-mono">MA1101</span>).</li>
        </ul>
      </div>
    </div>

    <div class="grid-4">
      <div class="card" style="text-align:center;">
        <div class="kpi-num">&lt; 3 min</div>
        <div class="kpi-label">Host &amp; Join Setup Time</div>
        <p class="small muted">Replaces 30 to 45 min scattered coordination</p>
      </div>
      <div class="card" style="text-align:center;">
        <div class="kpi-num">0</div>
        <div class="kpi-label">Double-Booking Errors</div>
        <p class="small muted">Enforced at PostgreSQL exclusion layer</p>
      </div>
      <div class="card" style="text-align:center;">
        <div class="kpi-num">&le; 10 min</div>
        <div class="kpi-label">Max Ghost Pod Lock</div>
        <p class="small muted">BullMQ releases empty rooms cleanly</p>
      </div>
      <div class="card" style="text-align:center;">
        <div class="kpi-num">100 / 100</div>
        <div class="kpi-label">Lighthouse Accessibility</div>
        <p class="small muted">WCAG AA high-contrast Light &amp; Dark UI</p>
      </div>
    </div>

    <div class="card-cream" style="display:flex; gap:14px; align-items:center;">
      ${onboardArt ? `<div class="art-box"><img src="${onboardArt}" alt="Course Study Clubs"></div>` : ''}
      <div>
        <h3>Proposal Summary &amp; Rubric Alignment</h3>
        <p>
          This Semifinal proposal details how Restudy addresses campus study friction (25%), delivers a cohesive four-role product workflow inspired by Reclub and Duolingo (25%), operates on a 100% deterministic TypeScript and PostgreSQL stack with zero runtime AI dependencies (20%), demonstrates verified implementation evidence across 33 automated tests plus browser E2E (20%), and presents an honest roadmap from our working local prototype to Final Day deployment (10%).
        </p>
      </div>
    </div>
  </div>

  <div class="footer">
    <span>TEAM VESTORION · RESTUDY PWA</span>
    <span>PAGE 1 OF 6 · EXECUTIVE OVERVIEW</span>
  </div>
</section>

<!-- PAGE 2: PROBLEM UNDERSTANDING & ALTERNATIVES (25%) -->
<section class="sheet">
  <div class="topbar">
    <span class="brand-pill">SECTION 1 · PROBLEM UNDERSTANDING</span>
    <span class="rubric-tag">RUBRIC WEIGHT: 25%</span>
  </div>

  <div class="stack" style="flex:1; justify-content:space-between;">
    <div class="card">
      <h2>Observed Campus Friction &amp; Supporting Evidence</h2>
      <p style="margin-bottom:8px;">
        University students preparing for exams or course deliverables at Labtek V face three tightly coupled bottlenecks that consume an estimated <strong>30 to 45 minutes</strong> per study session before productive learning even begins:
      </p>
      <div class="grid-3">
        <div class="card-cream">
          <h3>1. Partner &amp; Comfort Uncertainty</h3>
          <p class="small">Freshmen and female students frequently hesitate to join anonymous open study calls inside crowded chat groups without knowing group composition, noise vibe, or verified identity.</p>
        </div>
        <div class="card-cream">
          <h3>2. Scattered Notes &amp; Passive Meets</h3>
          <p class="small">Exam PDFs circulate in disappearing chat threads while informal meetups lack structured syllabus checklists or post-session knowledge checks.</p>
        </div>
        <div class="card-cream">
          <h3>3. Blind Availability &amp; Ghost Pods</h3>
          <p class="small">Manual reservation spreadsheets show zero live occupancy. When a student fails to show up, the discussion pod remains locked empty for the full slot.</p>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>Target Users &amp; Community Role Matrix (Reclub-Inspired)</h2>
      <table>
        <thead>
          <tr>
            <th>Role Archetype</th>
            <th>Core User Needs</th>
            <th>Restudy Permissions &amp; Value</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Study Member</strong><br><span class="font-mono small muted">STUDENT</span></td>
            <td>Find peers in the same course with clear topics, quiet vibes, and open seats.</td>
            <td>Joins Course Study Clubs, claims seats via 1 MCQ, checks in via QR + GPS, answers wrap-up quiz, earns Peer Kudos.</td>
          </tr>
          <tr>
            <td><strong>Club Captain</strong><br><span class="font-mono small muted">CLUB_LEADER</span></td>
            <td>Coordinate recurring exam clinics and keep syllabus sessions visible to club peers.</td>
            <td>All Member actions plus featuring official club sessions across the Explore feed and leading course clubs.</td>
          </tr>
          <tr>
            <td><strong>Peer Mentor</strong><br><span class="font-mono small muted">PEER_MENTOR</span></td>
            <td>Run verified senior tutoring clinics without unmanaged drop-in chaos.</td>
            <td>Eligible to unlock and host <span class="font-mono">PEER_MENTOR_ASSISTED</span> comfort-tagged sessions capped at room capacity.</td>
          </tr>
          <tr>
            <td><strong>Venue Admin</strong><br><span class="font-mono small muted">CAMPUS_STAFF</span></td>
            <td>Prevent ghost rooms, lock pods for repairs, and measure building utilization without spying.</td>
            <td>Accesses <span class="font-mono">/admin</span> maintenance locks, time blocks, syllabus CRUD, 30d KPIs, and anonymized PII-free CSV exports.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card">
      <h2>Analysis of Existing Alternatives vs. Restudy</h2>
      <table>
        <thead>
          <tr>
            <th>Evaluation Dimension</th>
            <th>WhatsApp / LINE Class Chats</th>
            <th>Static Google Forms &amp; Sheets</th>
            <th>Discord Study Servers</th>
            <th>Restudy PWA (Ours)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Course &amp; Syllabus Alignment</td>
            <td><span class="badge-no">Manual</span> Buried in scrollback</td>
            <td><span class="badge-no">None</span> Room names only</td>
            <td><span class="badge-blue">Partial</span> Channels per major</td>
            <td><span class="badge-yes">Native</span> 1 to 5 syllabus items per meet</td>
          </tr>
          <tr>
            <td>Double-Booking Prevention</td>
            <td><span class="badge-no">Zero</span> Race conditions</td>
            <td><span class="badge-no">Manual Staff Review</span></td>
            <td><span class="badge-no">No Room State</span></td>
            <td><span class="badge-yes">DB Lock</span> PostgreSQL btree_gist</td>
          </tr>
          <tr>
            <td>Ghost Booking Recovery</td>
            <td><span class="badge-no">None</span> Stays unused</td>
            <td><span class="badge-no">None</span> Locked 2 hours</td>
            <td><span class="badge-no">None</span> Virtual only</td>
            <td><span class="badge-yes">10m Release</span> BullMQ + reliability score</td>
          </tr>
          <tr>
            <td>Safety &amp; Comfort Filtering</td>
            <td><span class="badge-no">Exposed</span> Public numbers</td>
            <td><span class="badge-no">None</span></td>
            <td><span class="badge-no">Unverified Handles</span></td>
            <td><span class="badge-yes">Server Guard</span> Girls Only, zero PII leaks</td>
          </tr>
          <tr>
            <td>Verified Peer Engagement</td>
            <td><span class="badge-no">Passive Lurking</span></td>
            <td><span class="badge-no">None</span></td>
            <td><span class="badge-no">No Assessment</span></td>
            <td><span class="badge-yes">MCQ Gate</span> 1 MCQ entry + wrap-up quiz</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="footer">
    <span>TEAM VESTORION · RESTUDY PWA</span>
    <span>PAGE 2 OF 6 · PROBLEM UNDERSTANDING (25%)</span>
  </div>
</section>

<!-- PAGE 3: SOLUTION DESIGN & CORE WORKFLOW (25%) -->
<section class="sheet">
  <div class="topbar">
    <span class="brand-pill">SECTION 2 · SOLUTION DESIGN &amp; WORKFLOW</span>
    <span class="rubric-tag">RUBRIC WEIGHT: 25%</span>
  </div>

  <div class="stack" style="flex:1; justify-content:space-between;">
    <div class="card" style="display:flex; gap:14px; align-items:center;">
      ${gateArt ? `<div class="art-box"><img src="${gateArt}" alt="1-MCQ Ticket Gate"></div>` : ''}
      <div>
        <h2>Originality: Reclub Community Ergonomics + Duolingo Tactile Joy</h2>
        <p>
          Restudy replaces messy chat polls with a structured 5-stage deterministic quest. Rather than charging fees or relying on unreliable AI chatbots, every study meet acts as an interactive learning pass backed by course clubs, tactile 3D controls, Web Audio chimes, and transparent attendance etiquette (free cancellation before H-30 minutes).
        </p>
      </div>
    </div>

    <div class="grid-3">
      <div class="card-cream">
        <h3>Stage 1 · Discover &amp; Filter</h3>
        <p class="small">Select enrolled Course Study Clubs, browse the 7-day Asia/Jakarta (WIB) strip, spot open seats with Reclub facepile rings, or inspect the interactive 8-pod Labtek V SVG floor map.</p>
      </div>
      <div class="card-cream">
        <h3>Stage 2 · 3-Step Host &amp; 1-MCQ Gate</h3>
        <p class="small">Hosts reserve a pod in 3 steps with pinned PDFs (max 10 MB) and 1 seed MCQ. Joining peers submit 1 syllabus-aligned MCQ to lock a confirmed seat or join the FIFO waitlist.</p>
      </div>
      <div class="card-cream">
        <h3>Stage 3 · Check-In, Quiz &amp; Kudos</h3>
        <p class="small">Scan the 30s rotating pod kiosk QR inside the 150m geofence to unlock the live WebSocket checklist, finish the anti-self-answer 10m quiz, and send Peer Kudos.</p>
      </div>
    </div>

    <div class="grid-2">
      <div class="shot-frame">
        <img src="${shots.explore}" alt="Live Restudy Explore Clubs screen">
        <div class="shot-cap">LIVE PROTOTYPE · Course Study Clubs, 7-Day WIB Scroller &amp; Seat Facepiles (/)</div>
      </div>
      <div class="shot-frame">
        <img src="${shots.rooms}" alt="Live Restudy Labtek V 8-Pod Map">
        <div class="shot-cap">LIVE PROTOTYPE · Real-Time Labtek V 8-Pod SVG Floor Map (/rooms)</div>
      </div>
    </div>

    <div class="card" style="display:flex; gap:14px; align-items:center;">
      ${kudosArt ? `<div class="art-box"><img src="${kudosArt}" alt="Peer Kudos Celebration"></div>` : ''}
      <div>
        <h3>Case Alignment &amp; Core Guardrails</h3>
        <ul class="clean">
          <li><strong>Zero Chat Fragmentation:</strong> Collaboration stays focused around shared weekly syllabus checklists and verified PDF/HTTPS study packets.</li>
          <li><strong>Privacy-Safe Comfort Filters:</strong> <span class="font-mono">GIRLS_ONLY</span> and <span class="font-mono">PEER_MENTOR_ASSISTED</span> validate server-side without ever exposing student gender, NIM, or email on public rosters.</li>
          <li><strong>Fair Quiz &amp; Recognition Loop:</strong> Self-authored MCQs are excluded (<span class="font-mono">author_id != viewer_id</span>), answer keys reveal only after submit, and students recognize peers via <span class="font-mono">CLEAR_EXPLAINER</span>, <span class="font-mono">GREAT_MCQ</span>, and <span class="font-mono">ON_TIME_HERO</span> Kudos.</li>
        </ul>
      </div>
    </div>
  </div>

  <div class="footer">
    <span>TEAM VESTORION · RESTUDY PWA</span>
    <span>PAGE 3 OF 6 · SOLUTION DESIGN (25%)</span>
  </div>
</section>

<!-- PAGE 4: TECHNICAL FEASIBILITY & ARCHITECTURE (20%) -->
<section class="sheet">
  <div class="topbar">
    <span class="brand-pill">SECTION 3 · TECHNICAL FEASIBILITY</span>
    <span class="rubric-tag">RUBRIC WEIGHT: 20%</span>
  </div>

  <div class="stack" style="flex:1; justify-content:space-between;">
    <div class="card">
      <h2>Deterministic Full-Stack System Architecture</h2>
      <svg viewBox="0 0 820 195" width="100%" style="display:block; margin-top:4px; background:#F3EFE6; border-radius:12px; border:1.5px solid #CBD5E1;">
        <!-- Client Box -->
        <rect x="18" y="22" width="215" height="150" rx="14" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="2.5"/>
        <text x="32" y="45" font-family="Fredoka,sans-serif" font-size="13" font-weight="700" fill="#1D4ED8">Nuxt 3 Workbox PWA</text>
        <text x="32" y="65" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· Pinia Auth &amp; Offline PDF Cache</text>
        <text x="32" y="83" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· Socket.IO (/ws) &amp; Web Push SW</text>
        <text x="32" y="101" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· html5-qrcode + Geolocation</text>
        <text x="32" y="119" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· Kiosk Tablet Rotating QR UI</text>
        <rect x="32" y="135" width="185" height="24" rx="7" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="1"/>
        <text x="42" y="151" font-family="JetBrains Mono,monospace" font-size="9.5" font-weight="700" fill="#1E3A8A">@restudy/shared (Zod + Geo + QR)</text>

        <!-- Arrows Client <-> API -->
        <line x1="236" y1="74" x2="292" y2="74" stroke="#181D27" stroke-width="2.2"/>
        <polygon points="292,69 302,74 292,79" fill="#181D27"/>
        <text x="242" y="65" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#181D27">REST + JWT</text>
        <line x1="236" y1="122" x2="292" y2="122" stroke="#16A34A" stroke-width="2.2"/>
        <polygon points="292,117 302,122 292,127" fill="#16A34A"/>
        <text x="244" y="113" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#14532D">Socket.IO</text>

        <!-- API Box -->
        <rect x="304" y="22" width="235" height="150" rx="14" fill="#FFFFFF" stroke="#181D27" stroke-width="2.5"/>
        <text x="318" y="45" font-family="Fredoka,sans-serif" font-size="13" font-weight="700" fill="#181D27">NestJS Modular API</text>
        <text x="318" y="65" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· Auth, Courses, Pods, Meets Modules</text>
        <text x="318" y="83" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· Checkin, Kiosk, Quiz, Push Modules</text>
        <text x="318" y="101" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· Admin (RBAC) &amp; Telemetry CSV</text>
        <text x="318" y="119" font-family="Plus Jakarta Sans,sans-serif" font-size="10" fill="#334155">· RealtimeGateway + LifecycleService</text>
        <rect x="318" y="135" width="205" height="24" rx="7" fill="#FEF3C7" stroke="#D97706" stroke-width="1"/>
        <text x="327" y="151" font-family="JetBrains Mono,monospace" font-size="9.5" font-weight="700" fill="#78350F">Zero AI/LLM Runtime Dependencies</text>

        <!-- Arrows API -> Stores -->
        <line x1="541" y1="55" x2="588" y2="55" stroke="#181D27" stroke-width="2"/>
        <polygon points="588,50 597,55 588,60" fill="#181D27"/>
        <line x1="541" y1="98" x2="588" y2="98" stroke="#181D27" stroke-width="2"/>
        <polygon points="588,93 597,98 588,103" fill="#181D27"/>
        <line x1="541" y1="142" x2="588" y2="142" stroke="#181D27" stroke-width="2"/>
        <polygon points="588,137 597,142 588,147" fill="#181D27"/>

        <!-- Data Stores -->
        <rect x="599" y="20" width="203" height="46" rx="10" fill="#DCFCE7" stroke="#16A34A" stroke-width="2"/>
        <text x="610" y="39" font-family="Fredoka,sans-serif" font-size="11.5" font-weight="700" fill="#14532D">PostgreSQL 16 (Drizzle)</text>
        <text x="610" y="55" font-family="JetBrains Mono,monospace" font-size="8.8" fill="#14532D">btree_gist + FOR UPDATE locks</text>

        <rect x="599" y="74" width="203" height="46" rx="10" fill="#FFFFFF" stroke="#DC2626" stroke-width="2"/>
        <text x="610" y="93" font-family="Fredoka,sans-serif" font-size="11.5" font-weight="700" fill="#7F1D1D">Redis 7 + BullMQ Worker</text>
        <text x="610" y="109" font-family="JetBrains Mono,monospace" font-size="8.8" fill="#7F1D1D">H-15m, H-5m, +10m Auto-Release</text>

        <rect x="599" y="128" width="203" height="46" rx="10" fill="#FFFFFF" stroke="#475467" stroke-width="2"/>
        <text x="610" y="147" font-family="Fredoka,sans-serif" font-size="11.5" font-weight="700" fill="#181D27">MinIO S3 + VAPID Push</text>
        <text x="610" y="163" font-family="JetBrains Mono,monospace" font-size="8.8" fill="#334155">%PDF- verified notes &amp; Web Push</text>
      </svg>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>Key Engineering &amp; Security Guarantees</h3>
        <ul class="clean">
          <li><strong>Database Integrity:</strong> Partial exclusion constraint <span class="font-mono">no_overlapping_active_meets</span> guarantees zero overlapping room bookings even under simultaneous requests.</li>
          <li><strong>Anti-Ghost Check-In:</strong> Rotating tokens follow <span class="font-mono">RST1:podId:step:hmac16</span> (30s steps, +/- 1 tolerance) + Haversine check within 150m + up to 50m GPS accuracy buffer.</li>
          <li><strong>Upload Hygiene:</strong> Presigned PDF uploads verify <span class="font-mono">%PDF-</span> magic bytes server-side with a hard 10 MB cap.</li>
          <li><strong>Timezone Accuracy:</strong> UTC <span class="font-mono">timestamptz</span> in PostgreSQL; operating window <span class="font-mono">09:00 to 18:00 WIB</span> enforced cleanly.</li>
        </ul>
      </div>

      <div class="card">
        <h3>Achievable Scope Disciplines (v1.0 Pilot)</h3>
        <table>
          <thead>
            <tr><th>Included in v1.0</th><th>Explicitly Deferred</th></tr>
          </thead>
          <tbody>
            <tr><td>Reclub club rosters + seat facepiles</td><td>In-lobby text/voice/video chat</td></tr>
            <tr><td>Mock Campus SSO with 18 test accounts</td><td>Production ITB OAuth2 / INA SSO</td></tr>
            <tr><td>Single building (Labtek V, 8 Pods)</td><td>Campus-wide multi-building federation</td></tr>
            <tr><td>Deterministic peer MCQ + Kudos</td><td>AI-generated summaries or LLMs</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <div class="footer">
    <span>TEAM VESTORION · RESTUDY PWA</span>
    <span>PAGE 4 OF 6 · TECHNICAL FEASIBILITY (20%)</span>
  </div>
</section>

<!-- PAGE 5: EXECUTION, VALIDATION, ROLES & RISKS (20%) -->
<section class="sheet">
  <div class="topbar">
    <span class="brand-pill">SECTION 4 · EXECUTION &amp; VALIDATION</span>
    <span class="rubric-tag">RUBRIC WEIGHT: 20%</span>
  </div>

  <div class="stack" style="flex:1; justify-content:space-between;">
    <div class="grid-2">
      <div class="card">
        <h3>Completed Milestones (Phases 0 through 6)</h3>
        <table>
          <thead><tr><th>Phase</th><th>Delivered Scope</th><th>Status</th></tr></thead>
          <tbody>
            <tr><td>Phase 0-1</td><td>PRD, Schema, <span class="font-mono">btree_gist</span> Migration, Seed</td><td><span class="badge-yes">DONE</span></td></tr>
            <tr><td>Phase 2</td><td>Auth, Courses, Pods Map, MinIO, PWA Shell</td><td><span class="badge-yes">DONE</span></td></tr>
            <tr><td>Phase 3</td><td>Host Wizard, <span class="font-mono">FOR UPDATE</span> Seat &amp; Waitlist</td><td><span class="badge-yes">DONE</span></td></tr>
            <tr><td>Phase 4</td><td>Kiosk QR, Geofence, Socket.IO, BullMQ Jobs</td><td><span class="badge-yes">DONE</span></td></tr>
            <tr><td>Phase 5</td><td>Peer Quiz, Kudos, VAPID Push, Offline Cache</td><td><span class="badge-yes">DONE</span></td></tr>
            <tr><td>Phase 6</td><td>Staff Admin, Telemetry CSV, E2E &amp; Media</td><td><span class="badge-yes">DONE</span></td></tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <h3>Verified Automated Quality &amp; Concurrency Results</h3>
        <ul class="clean">
          <li><strong>Shared Package Tests:</strong> <span class="font-mono">7/7</span> passed (Haversine, HMAC QR, WIB schedule math, schemas).</li>
          <li><strong>API Integration &amp; Unit Tests:</strong> <span class="font-mono">26/26</span> passed across 8 test suites, including <strong>10 simultaneous joins for 2 open seats</strong> (strictly 2 confirmed, 8 waitlisted, atomic FIFO promotion), PG <span class="font-mono">23P01</span> overlap rejection, BullMQ <span class="font-mono">AUTO_RELEASED</span>, anti-self-answer MCQ filter, and PII-free CSV checks.</li>
          <li><strong>End-to-End Chrome Suite:</strong> Playwright walkthrough passed covering Login -> Host -> Join -> Kiosk QR -> Archive -> Admin CSV.</li>
          <li><strong>Accessibility &amp; Builds:</strong> Lighthouse Accessibility <strong>100/100</strong>; zero lint/type errors.</li>
        </ul>
      </div>
    </div>

    <div class="grid-2">
      <div class="shot-frame">
        <img src="${shots.kiosk}" alt="Live Restudy Pod Kiosk Display">
        <div class="shot-cap">LIVE PROTOTYPE · 30-Second Rotating Pod Kiosk QR Display (/kiosk/pod/...)</div>
      </div>
      <div class="shot-frame">
        <img src="${shots.admin}" alt="Live Restudy Staff Venue Admin Console">
        <div class="shot-cap">LIVE PROTOTYPE · Staff Venue Console, Maintenance Locks &amp; CSV Export (/admin)</div>
      </div>
    </div>

    <div class="card">
      <h3>Key Risks &amp; Concrete Mitigations</h3>
      <table>
        <thead><tr><th>Risk</th><th>Likelihood &amp; Impact</th><th>Implemented / Planned Mitigation</th></tr></thead>
        <tbody>
          <tr>
            <td>Concurrent double-booking or waitlist race conditions</td>
            <td>High impact on room trust</td>
            <td>Resolved at DB layer via <span class="font-mono">btree_gist</span> exclusion constraint and row-level <span class="font-mono">SELECT ... FOR UPDATE</span>.</td>
          </tr>
          <tr>
            <td>Remote screenshot QR sharing to bypass attendance</td>
            <td>Medium campus abuse</td>
            <td>30-second HMAC-SHA256 QR expiry + mandatory 150m building geofence + Host fallback QR requiring GPS verification.</td>
          </tr>
          <tr>
            <td>Indoor GPS drift across upper floors of Labtek V</td>
            <td>Medium field UX friction</td>
            <td>50m GPS accuracy buffer in geofence formula, plus Final Day on-site calibration across all 8 pod positions.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="footer">
    <span>TEAM VESTORION · RESTUDY PWA</span>
    <span>PAGE 5 OF 6 · EXECUTION &amp; VALIDATION (20%)</span>
  </div>
</section>

<!-- PAGE 6: PROGRESS HONESTY & FINAL DAY PLAN (10% COMMUNICATION) -->
<section class="sheet">
  <div class="topbar">
    <span class="brand-pill">SECTION 5 · PROGRESS HONESTY &amp; FINAL DAY PLAN</span>
    <span class="rubric-tag">RUBRIC WEIGHT: 10% COMMUNICATION</span>
  </div>

  <div class="stack" style="flex:1; justify-content:space-between;">
    <div class="card">
      <h2>Transparent Engineering Progress Ledger</h2>
      <p>
        In full alignment with our video presentation, the summary below distinguishes between production-ready capabilities already running and verified on our local stack versus remaining real-world integration tasks scheduled before Final Day.
      </p>
    </div>

    <div class="grid-2">
      <div class="card-mint">
        <h3 style="color:#14532D;">Completed &amp; Verified Today (Local Working MVP)</h3>
        <ul class="clean">
          <li style="color:#14532D;">Full Nuxt 3 Workbox PWA + NestJS API + PostgreSQL 16 + Redis + MinIO running locally.</li>
          <li style="color:#14532D;">Reclub-inspired Course Study Clubs, 4 roles, facepiles, Confirmed &amp; FIFO Waitlist tabs.</li>
          <li style="color:#14532D;">3-step Host Wizard with <span class="font-mono">btree_gist</span> overlap blocking and 10 MB PDF verification.</li>
          <li style="color:#14532D;">1-MCQ Ticket Gate, 30s rotating Kiosk QR, 150m Haversine geofence, WebSocket checklist.</li>
          <li style="color:#14532D;">BullMQ scheduled H-15m push alerts, H-5m check-in open, and H+10m auto-release penalties.</li>
          <li style="color:#14532D;">Anti-self-answer Wrap-Up Quiz, Peer Kudos badges, Quiz Archive, and Staff PII-free CSV.</li>
        </ul>
      </div>

      <div class="card-gold">
        <h3 style="color:#78350F;">Planned Remaining Tasks for Final Day</h3>
        <ul class="clean">
          <li style="color:#78350F;"><strong>Live Campus SSO:</strong> Replace mock pilot personas with official ITB Institutional OAuth2 / INA SSO provider tokens.</li>
          <li style="color:#78350F;"><strong>Physical Hardware Mounting:</strong> Provision dedicated kiosk tablets running <span class="font-mono">/kiosk/pod/:podId</span> outside Labtek V Pods 1 to 8.</li>
          <li style="color:#78350F;"><strong>Field GPS Calibration:</strong> Measure GPS accuracy variance inside Labtek V corridors to tune the 50m tolerance buffer.</li>
          <li style="color:#78350F;"><strong>15-Student Pilot Study:</strong> Conduct supervised pilot sessions measuring setup latency (&lt; 3 min), quiz completion (&ge; 80%), and usability (&ge; 4.0/5.0).</li>
        </ul>
      </div>
    </div>

    <div class="card">
      <h2>Final Day Deployment Timeline &amp; KPI Measurement</h2>
      <table>
        <thead>
          <tr><th>Stage</th><th>Activities</th><th>Success Exit Criteria</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Week 1 · Hardening</strong></td>
            <td>Connect staging ITB OAuth2 callback, verify HTTPS VAPID push on Android/iOS Safari &amp; Chrome.</td>
            <td>Verified institutional login &amp; live push alert delivery on student phones.</td>
          </tr>
          <tr>
            <td><strong>Week 2 · Venue Setup</strong></td>
            <td>Mount Labtek V Pod kiosks in fullscreen pinned PWA mode; validate indoor geofence coordinates.</td>
            <td>All 8 pods stream live <span class="font-mono">kiosk:qr_rotated</span> tokens cleanly with &lt; 2s latency.</td>
          </tr>
          <tr>
            <td><strong>Week 3 · 15-Student Pilot</strong></td>
            <td>Run live study sessions across <span class="font-mono">IF2110</span> to <span class="font-mono">MA1101</span>; export telemetry via <span class="font-mono">/admin</span> CSV.</td>
            <td>0 double-bookings, median host/join &lt; 180s, &ge; 80% quiz completion, SUS &ge; 4.0/5.0.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card-cream" style="text-align:center;">
      <p style="font-family:'Fredoka',sans-serif; font-size:13px; font-weight:700; color:#1D4ED8;">
        Team Vestorion · Rivaldi Gunawan Yusuf · Nawal Alhamid · Hella Dwi Pratiwi · Smarter Campus and Learning
      </p>
      <p class="small muted">Accompanying Live Prototype Presentation: restudy-demo-presentation.mp4 (under 3 minutes, 1080p English narration)</p>
    </div>
  </div>

  <div class="footer">
    <span>TEAM VESTORION · RESTUDY PWA</span>
    <span>PAGE 6 OF 6 · PROGRESS HONESTY &amp; NEXT STEPS</span>
  </div>
</section>

</body>
</html>`;
}

async function run() {
  console.log('1/3 Provisioning showcase fixture for live proposal screenshots...');
  execFileSync(
    'pnpm',
    ['--filter', 'api', 'exec', 'tsx', 'src/db/demo-video-fixture.ts', 'setup'],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );

  let shots;
  try {
    console.log('2/3 Capturing live 1280x760 screenshots from running Restudy app...');
    shots = await captureLiveScreenshots();
  } finally {
    spawnSync(
      'pnpm',
      ['--filter', 'api', 'exec', 'tsx', 'src/db/demo-video-fixture.ts', 'cleanup'],
      { cwd: ROOT_DIR, stdio: 'inherit' },
    );
  }

  console.log('3/3 Rendering A4 Semifinal Proposal PDF styled in Campus Club Quest...');
  const fontCss = loadFontFaceCss();
  const html = buildHtml(shots, fontCss);

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({
      path: OUTPUT_PDF,
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
    });
  } finally {
    await browser.close();
  }

  console.log(`Semifinal Proposal PDF written: ${OUTPUT_PDF}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
