import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const OUT_DIR = resolve(ROOT_DIR, 'apps/web/public/illustrations');

function loadMetaApiKey() {
  if (process.env.META_API_KEY) {
    return process.env.META_API_KEY.trim();
  }
  const envPath = resolve(ROOT_DIR, '.env');
  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (key === 'META_API_KEY' && value) {
      return value;
    }
  }
  throw new Error('META_API_KEY is missing from environment and .env');
}

const STYLE_PREFIX = [
  'Playful modern flat-3D vector character illustration in the cheerful tactile spirit of Duolingo and modern campus clubs,',
  'smooth rounded geometric shapes, crisp vector shading, clean solid warm cream #FFFDF7 background,',
  'vibrant electric cobalt blue (#1D4ED8), mint emerald green (#16A34A), and sunburst gold (#FACC15) accents.',
  'CRITICAL: strictly ZERO text, ZERO letters, ZERO numbers, ZERO words, and ZERO speech bubbles anywhere in the image.',
].join(' ');

const ILLUSTRATIONS = [
  {
    filename: 'hero-campus-club.webp',
    prompt: `${STYLE_PREFIX} Scene: Podo, an original cute friendly campus red panda mascot wearing round blue study glasses and a cobalt varsity scarf, holding up a chunky golden ticket and high-fiving two smiling college students beside a bright cozy rounded glass study pod with glowing lamp light.`,
  },
  {
    filename: 'onboarding-clubs.webp',
    prompt: `${STYLE_PREFIX} Scene: Podo the cheerful red panda mascot with round blue glasses waving warmly beside a neat joyful stack of colorful geometric hardcover textbooks, an emerald triangular ruler, a starry gold club pin badge, and floating round study tokens.`,
  },
  {
    filename: 'empty-feed-pod.webp',
    prompt: `${STYLE_PREFIX} Scene: Cozy circular glass campus study pod seen in clean isometric 3D view with a warm wooden round table, four bright colorful stools (cobalt, gold, emerald, coral), open notebooks, and one glowing golden study ticket waiting neatly on the center table.`,
  },
  {
    filename: 'host-wizard-launch.webp',
    prompt: `${STYLE_PREFIX} Scene: Enthusiastic Podo the red panda mascot wearing blue glasses holding a sleek cobalt megaphone while pointing happily at a rounded floating daily planner block with emerald checkmarks and bright golden clock dials.`,
  },
  {
    filename: 'mcq-ticket-gate.webp',
    prompt: `${STYLE_PREFIX} Scene: Close-up centerpiece of a chunky serrated golden boarding pass ticket unlocking a friendly rounded cobalt padlock, surrounded by four floating tactile rounded square gems (emerald, sky blue, gold, coral) and sparkle shapes.`,
  },
  {
    filename: 'kudos-celebration.webp',
    prompt: `${STYLE_PREFIX} Scene: Joyful Podo the red panda mascot wearing round blue glasses cheering alongside two smiling diverse college students holding a shiny emerald shield emblem and a bright golden star medal amid simple geometric confetti shapes.`,
  },
];

async function generateOne(apiKey, item) {
  const res = await fetch('https://api.meta.ai/v1/images/generations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'muse-image-1.0',
      prompt: item.prompt,
      n: 1,
      size: '1024x1024',
      output_format: 'webp',
      response_format: 'b64_json',
      reasoning_strength: 'low',
      tool_enablement: {
        enable_image_search: false,
        enable_web_search: false,
        enable_shell: false,
      },
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text();
    throw new Error(`Meta image API error for ${item.filename} (${res.status}): ${bodyText}`);
  }

  const data = await res.json();
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error(`No b64_json returned for ${item.filename}`);
  }

  const outPath = resolve(OUT_DIR, item.filename);
  const bytes = Buffer.from(b64, 'base64');
  writeFileSync(outPath, bytes);
  console.log(`Generated ${item.filename} (${bytes.length} bytes)`);
}

async function main() {
  const apiKey = loadMetaApiKey();
  mkdirSync(OUT_DIR, { recursive: true });
  await Promise.all(ILLUSTRATIONS.map((item) => generateOne(apiKey, item)));
  console.log('All 6 illustrations generated successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
