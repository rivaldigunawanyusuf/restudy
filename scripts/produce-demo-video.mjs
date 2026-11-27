import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT_DIR = resolve(import.meta.dirname, '..');
const WORK_DIR = join(ROOT_DIR, '.demo-video-work');
const OUTPUT_MP4 = resolve(process.env.HOME || '~', 'Documents', 'restudy-demo-presentation.mp4');

const SHOWCASE_LIVE_ID = '00000000-0000-4000-8500-000000000091';
const SHOWCASE_QUIZ_ID = '00000000-0000-4000-8500-000000000092';

const CHAPTERS = [
  {
    id: 'team-context',
    title: '01 · Team & Context · Smarter Campus & Learning',
    caption: 'Team Vestorion · Bandung Institute of Technology · Labtek V 8-Pod Pilot',
    minSeconds: 17,
    segments: [
      'Hi judges! We are Team Vestorion: Rivaldi Gunawan Yusuf, Nawal Alhamid, and Hella Dwi Pratiwi, addressing the Smarter Campus and Learning case at Bandung Institute of Technology.',
      'Meet Restudy, a mobile-first web app uniting course-linked peer study clubs with live campus discussion pod booking.',
    ],
  },
  {
    id: 'problem-solution',
    title: '02 · Problem, Alternatives & 4-Role Solution Design',
    caption: 'Cutting 30 to 45 minutes of fragmented coordination down to under 3 minutes',
    minSeconds: 24,
    segments: [
      'Students lose thirty to forty-five minutes per session across scattered chats and manual room forms that leave booked pods empty.',
      'Unlike static calendars or generic group chats, Restudy blends Reclub community flow with Duolingo tactile energy across four roles: Study Members, Club Captains, Peer Mentors, and Venue Admins.',
      'Verified comfort tags, syllabus topics, and course clubs match peers cleanly while cutting setup under three minutes.',
    ],
  },
  {
    id: 'prototype-host-join',
    title: '03 · Live Prototype · 8-Pod Map, Host Wizard & 1-MCQ Gate',
    caption: 'PostgreSQL btree-gist prevents double-booking; 1-MCQ ticket unlocks seats & FIFO waitlist',
    minSeconds: 30,
    segments: [
      'Here is our live prototype in action. Students check real-time availability on the eight-pod Labtek Five floor map, then launch the three-step Host Wizard.',
      'PostgreSQL exclusion constraints block double-bookings directly at the database layer.',
      'To claim an open seat or join the automatic FIFO waitlist, each peer contributes one syllabus-linked multiple-choice question so everyone arrives prepared.',
    ],
  },
  {
    id: 'prototype-live-quiz',
    title: '04 · Live Prototype · Kiosk QR, GPS Check-In & Peer Quiz',
    caption: '30s HMAC QR + 150m Geofence + BullMQ H+10m Auto-Release + Anti-Self-Answer Quiz',
    minSeconds: 33,
    segments: [
      'At the pod door, a kiosk rotates a cryptographic QR token every thirty seconds, validated against a one-hundred-fifty-meter campus geofence.',
      'Unclaimed pods auto-release after ten minutes via BullMQ. Checking in unlocks a live WebSocket syllabus checklist for everyone in the room.',
      'In the final ten minutes, peers take a wrap-up quiz that excludes self-authored questions, reveals explanations, and awards Peer Kudos badges.',
    ],
  },
  {
    id: 'technical-validation',
    title: '05 · Technical Feasibility & Validation',
    caption: 'NestJS + Drizzle + Redis/BullMQ + Workbox PWA · 33 Tests + E2E + Lighthouse 100',
    minSeconds: 18,
    segments: [
      'For campus staff, the Venue Console tracks thirty-day check-in and auto-release rates, locks maintenance pods, and exports anonymized PII-free CSV logs.',
      'Our deterministic stack is validated with thirty-three unit and concurrency tests, end-to-end Chrome automation, and a one-hundred Lighthouse accessibility score.',
    ],
  },
  {
    id: 'progress-next-steps',
    title: '06 · Honest Progress & Final Day Roadmap',
    caption: '100% Working Local MVP Today vs Upcoming Physical Labtek V Pilot Rollout',
    minSeconds: 22,
    segments: [
      'Being transparent about our progress: every workflow shown today is fully built and tested locally using mock campus SSO accounts.',
      'Before Final Day, our next steps are integrating live university SSO, deploying physical tablets at Labtek Five pods, and running our fifteen-student on-site pilot.',
      'Thank you for watching from Team Vestorion!',
    ],
  },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitRemaining(chapterStartMs, durationSec) {
  const elapsed = Date.now() - chapterStartMs;
  const targetMs = durationSec * 1000;
  if (elapsed < targetMs) {
    await sleep(targetMs - elapsed);
  }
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

async function setHud(page, title, subtitleText) {
  await page.evaluate(
    ([hudTitle, hudSub]) => {
      let el = document.getElementById('restudy-demo-hud');
      if (!el) {
        el = document.createElement('div');
        el.id = 'restudy-demo-hud';
        el.style.cssText = [
          'position:fixed',
          'left:24px',
          'right:24px',
          'bottom:20px',
          'margin:0 auto',
          'max-width:1180px',
          'z-index:2147483646',
          'background:rgba(15,23,42,0.94)',
          'color:#FFFDF7',
          'border:2px solid #FACC15',
          'box-shadow:0 6px 0 #1E3A8A, 0 14px 28px rgba(0,0,0,0.4)',
          'border-radius:18px',
          'padding:14px 22px',
          'font-family:system-ui,-apple-system,sans-serif',
          'pointer-events:none',
        ].join(';');
        document.body.appendChild(el);
      }
      el.innerHTML = '';
      const badge = document.createElement('div');
      badge.style.cssText =
        'font-size:12px;font-weight:800;letter-spacing:0.06em;color:#FACC15;text-transform:uppercase;margin-bottom:5px;';
      badge.textContent = hudTitle;

      const body = document.createElement('div');
      body.style.cssText = 'font-size:17px;font-weight:600;line-height:1.4;color:#FFFDF7;';
      body.textContent = hudSub;

      el.appendChild(badge);
      el.appendChild(body);
    },
    [title, subtitleText],
  );
}

function startSubtitleTicker(page, chapter) {
  let stopped = false;
  const subs = chapter.subtitles || [];
  let activeSub = subs[0]?.text || chapter.caption;
  const startedAt = Date.now();

  const timer = setInterval(() => {
    if (stopped) return;
    const elapsedSec = (Date.now() - startedAt) / 1000;
    for (const s of subs) {
      if (elapsedSec >= s.offsetSec) {
        activeSub = s.text;
      }
    }
    void setHud(page, chapter.title, activeSub).catch(() => undefined);
  }, 400);

  void setHud(page, chapter.title, activeSub).catch(() => undefined);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    async refreshNow() {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      for (const s of subs) {
        if (elapsedSec >= s.offsetSec) {
          activeSub = s.text;
        }
      }
      await setHud(page, chapter.title, activeSub);
    },
  };
}

async function showTeamIntroCard(page) {
  await page.evaluate(() => {
    const existing = document.getElementById('restudy-team-card');
    if (existing) existing.remove();
    const card = document.createElement('div');
    card.id = 'restudy-team-card';
    card.style.cssText = [
      'position:fixed',
      'top:24px',
      'left:24px',
      'right:24px',
      'margin:0 auto',
      'max-width:1180px',
      'z-index:2147483645',
      'background:linear-gradient(135deg,#1D4ED8 0%,#1E3A8A 100%)',
      'color:#FFFDF7',
      'border:3px solid #FACC15',
      'box-shadow:0 8px 0 #0F172A, 0 18px 36px rgba(15,23,42,0.4)',
      'border-radius:22px',
      'padding:20px 28px',
      'font-family:system-ui,-apple-system,sans-serif',
      'display:flex',
      'justify-content:space-between',
      'align-items:center',
      'gap:24px',
      'pointer-events:none',
    ].join(';');

    const left = document.createElement('div');
    const pill = document.createElement('div');
    pill.textContent = 'SEMIFINAL PROTOTYPE · SMARTER CAMPUS & LEARNING';
    pill.style.cssText =
      'display:inline-block;background:#FACC15;color:#111827;font-size:12px;font-weight:800;padding:4px 10px;border-radius:8px;margin-bottom:8px;';
    const heading = document.createElement('div');
    heading.textContent = 'Team Vestorion · Restudy PWA';
    heading.style.cssText = 'font-size:28px;font-weight:800;line-height:1.2;margin-bottom:6px;';
    const members = document.createElement('div');
    members.textContent =
      'Rivaldi Gunawan Yusuf · Nawal Alhamid · Hella Dwi Pratiwi · GDG Bandung Institute of Technology';
    members.style.cssText = 'font-size:15px;font-weight:600;color:#E0E7FF;';
    left.appendChild(pill);
    left.appendChild(heading);
    left.appendChild(members);

    const right = document.createElement('div');
    right.style.cssText =
      'background:rgba(15,23,42,0.45);border:2px solid rgba(250,204,21,0.7);border-radius:14px;padding:12px 18px;text-align:right;flex-shrink:0;';
    const statLabel = document.createElement('div');
    statLabel.textContent = 'PILOT TARGET SCOPE';
    statLabel.style.cssText = 'font-size:11px;font-weight:800;color:#FACC15;letter-spacing:0.06em;';
    const statVal = document.createElement('div');
    statVal.textContent = 'Labtek V · 8 Study Pods · 15 Students';
    statVal.style.cssText = 'font-size:15px;font-weight:700;color:#FFFDF7;margin-top:3px;';
    right.appendChild(statLabel);
    right.appendChild(statVal);

    card.appendChild(left);
    card.appendChild(right);
    document.body.appendChild(card);
  });
}

async function removeElement(page, id) {
  await page.evaluate((targetId) => {
    const el = document.getElementById(targetId);
    if (el) el.remove();
  }, id);
}

async function showHonestyRoadmapCard(page) {
  await page.evaluate(() => {
    const existing = document.getElementById('restudy-roadmap-card');
    if (existing) existing.remove();

    const wrap = document.createElement('div');
    wrap.id = 'restudy-roadmap-card';
    wrap.style.cssText = [
      'position:fixed',
      'top:32px',
      'left:24px',
      'right:24px',
      'margin:0 auto',
      'max-width:1180px',
      'z-index:2147483645',
      'background:#FFFDF7',
      'color:#1E293B',
      'border:3px solid #1E293B',
      'box-shadow:0 10px 0 #1D4ED8, 0 24px 48px rgba(15,23,42,0.45)',
      'border-radius:24px',
      'padding:26px 30px',
      'font-family:system-ui,-apple-system,sans-serif',
      'pointer-events:none',
    ].join(';');

    const top = document.createElement('div');
    top.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;border-bottom:2px solid #E2E8F0;padding-bottom:14px;';
    const title = document.createElement('div');
    title.textContent = 'Progress Honesty & Final Day Execution Plan';
    title.style.cssText = 'font-size:24px;font-weight:800;color:#0F172A;';
    const badge = document.createElement('div');
    badge.textContent = 'TEAM VESTORION · SEMIFINAL VERIFICATION';
    badge.style.cssText = 'background:#1D4ED8;color:#FFFDF7;font-size:12px;font-weight:800;padding:6px 12px;border-radius:10px;';
    top.appendChild(title);
    top.appendChild(badge);

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:20px;';

    function buildColumn(colTitle, bg, border, titleColor, items) {
      const box = document.createElement('div');
      box.style.cssText = `background:${bg};border:2px solid ${border};border-radius:16px;padding:18px 20px;`;
      const h = document.createElement('div');
      h.textContent = colTitle;
      h.style.cssText = `font-size:16px;font-weight:800;color:${titleColor};margin-bottom:10px;`;
      const ul = document.createElement('ul');
      ul.style.cssText = 'margin:0;padding-left:18px;font-size:14px;font-weight:600;line-height:1.55;color:#1E293B;';
      for (const item of items) {
        const li = document.createElement('li');
        li.textContent = item;
        li.style.marginBottom = '4px';
        ul.appendChild(li);
      }
      box.appendChild(h);
      box.appendChild(ul);
      return box;
    }

    grid.appendChild(
      buildColumn(
        'BUILT & VERIFIED TODAY (WORKING LOCAL PROTOTYPE)',
        '#ECFDF5',
        '#10B981',
        '#065F46',
        [
          'Full Nuxt 3 Workbox PWA + NestJS + PostgreSQL 16 + Redis/BullMQ',
          'ACID double-booking guard (btree_gist) & FOR UPDATE waitlist queue',
          'Course Clubs, 8-Pod SVG Floor Map, 3-Step Host Wizard & 1-MCQ Gate',
          '30s HMAC Kiosk QR, 150m Geofence, WebSocket Checklist & H+10m Release',
          'Anti-self-answer Peer Quiz, Peer Kudos & Staff PII-Free CSV Export',
          'Verified: 33 Unit/Integration Tests + Chrome E2E + Lighthouse 100',
        ],
      ),
    );

    grid.appendChild(
      buildColumn(
        'REMAINING NEXT STEPS FOR FINAL DAY PILOT',
        '#FEFCE8',
        '#EAB308',
        '#854D0E',
        [
          'Replace mock pilot personas with live ITB Institutional SSO / OAuth2',
          'Deploy physical tablet kiosks outside Labtek V Pods 1 through 8',
          'Run live 15-student campus usability pilot (target SUS score >= 4.0/5)',
          'Tune multi-floor GPS accuracy buffer using real building telemetry',
        ],
      ),
    );

    wrap.appendChild(top);
    wrap.appendChild(grid);
    document.body.appendChild(wrap);
  });
}

async function run() {
  if (existsSync(WORK_DIR)) {
    rmSync(WORK_DIR, { recursive: true, force: true });
  }
  mkdirSync(WORK_DIR, { recursive: true });

  console.log('1/4 Provisioning clean demo showcase data in restudy_dev...');
  execFileSync(
    'pnpm',
    ['--filter', 'api', 'exec', 'tsx', 'src/db/demo-video-fixture.ts', 'setup'],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );

  let videoPath = null;
  const manifestInputPath = join(WORK_DIR, 'chapters.json');
  writeFileSync(manifestInputPath, JSON.stringify(CHAPTERS, null, 2));

  console.log('2/4 Synthesizing English Semifinal Rubric voiceover & synced subtitles...');
  execFileSync(
    'uv',
    [
      'run',
      '--with',
      'edge-tts',
      '--with',
      'imageio-ffmpeg',
      'python3',
      join(ROOT_DIR, 'scripts', 'mix_demo_video.py'),
      'tts',
      '--manifest',
      manifestInputPath,
      '--workdir',
      WORK_DIR,
    ],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );

  const timed = JSON.parse(readFileSync(join(WORK_DIR, 'manifest_timed.json'), 'utf8'));
  console.log(`Timed timeline total: ${timed.totalDurationSec}s across ${timed.chapters.length} chapters.`);

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    geolocation: { latitude: -6.8906, longitude: 107.6105 },
    permissions: ['geolocation'],
    recordVideo: {
      dir: WORK_DIR,
      size: { width: 1920, height: 1080 },
    },
  });

  try {
    const page = await context.newPage();

    // Chapter 1: Team & Context Introduction
    let ch = timed.chapters[0];
    let t0 = Date.now();
    await page.goto('http://localhost:3000/login', { waitUntil: 'networkidle' });
    let ticker = startSubtitleTicker(page, ch);
    await showTeamIntroCard(page);
    await sleep(6500);
    await removeElement(page, 'restudy-team-card');
    await page.mouse.wheel(0, 260);
    await sleep(2200);
    await waitRemaining(t0, ch.durationSec);
    ticker.stop();

    // Chapter 2: Problem, Alternatives & 4-Role Solution Design
    ch = timed.chapters[1];
    t0 = Date.now();
    ticker = startSubtitleTicker(page, ch);
    await loginWithForm(page, 'rivaldi.yusuf@std.itb.ac.id');
    await ticker.refreshNow();
    await sleep(3000);
    await page.getByRole('button', { name: /IF2110/i }).first().click().catch(() => undefined);
    await sleep(2500);
    await page.mouse.wheel(0, 320);
    await sleep(3000);
    await page.goto('http://localhost:3000/onboarding', { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await sleep(3500);
    await waitRemaining(t0, ch.durationSec);
    ticker.stop();

    // Chapter 3: Live Prototype Part 1 (8-Pod Map, Host Wizard & 1-MCQ Seat Lock)
    ch = timed.chapters[2];
    t0 = Date.now();
    ticker = startSubtitleTicker(page, ch);
    await page.goto('http://localhost:3000/rooms', { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await sleep(2400);
    await page.getByText('POD-01').first().click().catch(() => undefined);
    await sleep(1600);

    await page.goto('http://localhost:3000/host', { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await page.getByRole('button', { name: /POD-08/i }).click();
    await page.getByRole('button', { name: '14:00-15:30' }).click();
    await sleep(1000);
    await page.getByRole('button', { name: 'Next: Club & Syllabus' }).click();
    await page.locator('#wizard-title').fill('IF2110 Community Graph Jam');
    await sleep(900);
    await page.getByRole('button', { name: 'Next: Seats & Host MCQ' }).click();
    await page.locator('#host-mcq-question').fill('Which traversal discovers nodes level by level from the root?');
    await page.getByRole('textbox', { name: 'Option A' }).fill('Breadth-First Search');
    await page.getByRole('textbox', { name: 'Option B' }).fill('Depth-First Search');
    await page.getByRole('textbox', { name: 'Option C' }).fill('Binary Search');
    await page.getByRole('textbox', { name: 'Option D' }).fill('Quick Sort');
    await page.getByRole('button', { name: 'Book Pod & Launch Meet' }).click();
    await page.waitForURL(/\/meets\/[0-9a-f-]+$/);
    const createdMeetId = page.url().split('/').pop();
    await ticker.refreshNow();

    await logoutUser(page);
    await loginWithForm(page, 'nadia.putri@std.itb.ac.id');
    await page.goto(`http://localhost:3000/meets/${createdMeetId}`, { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await page.getByRole('button', { name: 'Claim Seat via 1 MCQ' }).click();
    const dialog = page.locator('dialog');
    await dialog.locator('#join-mcq-question').fill('What is the worst-case lookup height of an unbalanced BST?');
    await dialog.getByRole('textbox', { name: 'Option A' }).fill('O(n)');
    await dialog.getByRole('textbox', { name: 'Option B' }).fill('O(1)');
    await dialog.getByRole('textbox', { name: 'Option C' }).fill('O(log n)');
    await dialog.getByRole('textbox', { name: 'Option D' }).fill('O(n^2)');
    await dialog.getByRole('button', { name: 'Submit MCQ & Lock Seat' }).click();
    await sleep(2200);
    await waitRemaining(t0, ch.durationSec);
    ticker.stop();

    // Chapter 4: Live Prototype Part 2 (Kiosk QR, GPS Check-In, Final Quiz & Peer Kudos)
    ch = timed.chapters[3];
    t0 = Date.now();
    ticker = startSubtitleTicker(page, ch);
    await page.goto(
      'http://localhost:3000/kiosk/pod/00000000-0000-4000-8100-000000000006?token=kiosk-token-pod-06',
      { waitUntil: 'networkidle' },
    );
    await ticker.refreshNow();
    await sleep(2800);
    const rstTokenRaw = await page.getByText(/RST1:/).first().textContent();
    const rstToken = rstTokenRaw?.match(/RST1:[0-9a-f-]+:\d+:[0-9a-f]+/i)?.[0] ?? '';

    await logoutUser(page);
    await loginWithForm(page, 'rivaldi.yusuf@std.itb.ac.id');
    await page.goto(`http://localhost:3000/meets/${SHOWCASE_LIVE_ID}/live`, { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    if (rstToken) {
      await page.locator('#manual-qr-token').fill(rstToken);
      await page.getByRole('button', { name: 'Verify QR & Check In' }).click();
      await sleep(2000);
      await page.getByRole('button', { name: /Binary Search Tree/i }).first().click().catch(() => undefined);
      await sleep(1600);
    }

    await page.goto(`http://localhost:3000/meets/${SHOWCASE_QUIZ_ID}/quiz`, { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await sleep(1400);
    await page.getByRole('button', { name: /Depth-First Search/i }).first().click().catch(() => undefined);
    await page.getByRole('button', { name: 'Next' }).click().catch(() => undefined);
    await page.getByRole('button', { name: /Shortest path distance/i }).first().click().catch(() => undefined);
    await page.getByRole('button', { name: 'Submit Final Quiz' }).click().catch(() => undefined);
    await sleep(2200);
    await page.getByRole('button', { name: 'Clear Explainer' }).first().click().catch(() => undefined);
    await sleep(1800);
    await page.goto('http://localhost:3000/my-meets', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Past Archive/i }).click();
    await ticker.refreshNow();
    await waitRemaining(t0, ch.durationSec);
    ticker.stop();

    // Chapter 5: Technical Feasibility & Validation (Admin Console)
    ch = timed.chapters[4];
    t0 = Date.now();
    ticker = startSubtitleTicker(page, ch);
    await logoutUser(page);
    await loginWithForm(page, 'staff.labtek@itb.ac.id');
    await page.goto('http://localhost:3000/admin', { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await sleep(2600);
    await page.mouse.wheel(0, 380);
    await sleep(2400);
    await page.mouse.wheel(0, -380);
    await waitRemaining(t0, ch.durationSec);
    ticker.stop();

    // Chapter 6: Progress Honesty & Next Steps
    ch = timed.chapters[5];
    t0 = Date.now();
    ticker = startSubtitleTicker(page, ch);
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle' });
    await ticker.refreshNow();
    await showHonestyRoadmapCard(page);
    await waitRemaining(t0, ch.durationSec);
    ticker.stop();

    const videoObj = page.video();
    await context.close();
    videoPath = await videoObj.path();
  } finally {
    await browser.close();
    console.log('Cleaning up temporary showcase fixtures from restudy_dev...');
    spawnSync(
      'pnpm',
      ['--filter', 'api', 'exec', 'tsx', 'src/db/demo-video-fixture.ts', 'cleanup'],
      { cwd: ROOT_DIR, stdio: 'inherit' },
    );
  }

  if (!videoPath) {
    throw new Error('Playwright failed to record video.');
  }

  console.log('4/4 Muxing 1080p MP4 with English voiceover and marimba BGM...');
  execFileSync(
    'uv',
    [
      'run',
      '--with',
      'edge-tts',
      '--with',
      'imageio-ffmpeg',
      'python3',
      join(ROOT_DIR, 'scripts', 'mix_demo_video.py'),
      'mux',
      '--video',
      videoPath,
      '--voiceover',
      timed.voiceoverPath,
      '--workdir',
      WORK_DIR,
      '--output',
      OUTPUT_MP4,
    ],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );

  console.log(`Presentation MP4 ready: ${OUTPUT_MP4}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
