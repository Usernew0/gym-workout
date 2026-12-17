/**
 * Shoots the Progress tab out of the real member shell, in English and Arabic, on both
 * periods, and prints the numbers it actually rendered.
 *
 * This is not a mockup: it builds `GymApp` with the data services stubbed (the same harness
 * the theme and free-session proofs use), clicks the real التقدم tab, and screenshots the
 * real DOM. Every figure in the picture is computed by `aggregateMuscleFocus` from the
 * fixture's logged sets at the moment of the shot.
 *
 * Usage: node scripts/progress-shots.mjs [outDir]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
const outDir = process.argv[2] || '/downloads/progress-shots';
fs.mkdirSync(outDir, { recursive: true });

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (days) => new Date(NOW - days * DAY).toISOString();

const setList = (count, weight, reps = '8') =>
  Array.from({ length: count }, (_, i) => ({ setNumber: i + 1, weight, reps, unit: 'kg' }));

/**
 * Six weeks of a real-looking programme, every exercise a reviewed catalogue entry so the
 * map actually colours. Week 1 is heavier than week 2 on purpose, so the 7-day card has a
 * real change to report, and weeks 5-6 sit inside the previous 30 days for the same reason.
 */
const WEEKS = [
  { key: 'w1', daysAgo: 2, volume: 'heavy' },
  { key: 'w2', daysAgo: 9, volume: 'light' },
  { key: 'w3', daysAgo: 16, volume: 'mid' },
  { key: 'w4', daysAgo: 23, volume: 'light' },
  { key: 'w5', daysAgo: 37, volume: 'light' },
  { key: 'w6', daysAgo: 44, volume: 'lightest' },
];

const SHAPE = {
  heavy: [
    ['Barbell Bench Press', 5, '82.5', '8'],
    ['Overhead Press', 3, '45', '8'],
    ['Lateral Raise', 3, '12', '12'],
    ['Cable Triceps Pushdown', 3, '30', '10'],
    ['Lat Pulldown', 4, '60', '10'],
    ['Seated Cable Row', 3, '55', '10'],
    ['Back Squat', 4, '110', '6'],
    ['Romanian Deadlift', 3, '90', '8'],
    ['Leg Curl', 2, '45', '12'],
  ],
  mid: [
    ['Barbell Bench Press', 4, '80', '8'],
    ['Overhead Press', 3, '42.5', '8'],
    ['Lateral Raise', 3, '12', '12'],
    ['Cable Triceps Pushdown', 3, '27.5', '10'],
    ['Lat Pulldown', 4, '57.5', '10'],
    ['Seated Cable Row', 3, '52.5', '10'],
    ['Back Squat', 4, '105', '6'],
    ['Romanian Deadlift', 3, '85', '8'],
    ['Leg Curl', 2, '42.5', '12'],
  ],
  light: [
    ['Barbell Bench Press', 3, '80', '8'],
    ['Overhead Press', 2, '40', '8'],
    ['Lateral Raise', 2, '10', '12'],
    ['Lat Pulldown', 3, '55', '10'],
    ['Back Squat', 3, '100', '6'],
    ['Leg Curl', 2, '40', '12'],
  ],
  lightest: [
    ['Barbell Bench Press', 3, '77.5', '8'],
    ['Lat Pulldown', 3, '52.5', '10'],
    ['Back Squat', 3, '95', '6'],
  ],
};

const idOf = (name) => name.toLowerCase().replace(/[^a-z]+/g, '-');

const exercises = [];
const seen = new Set();
for (const week of WEEKS) {
  for (const [name] of SHAPE[week.volume]) {
    if (seen.has(name)) continue;
    seen.add(name);
    exercises.push({ id: idOf(name), name, day: 'Full body' });
  }
}

const plan = {
  id: 'plan_progress_demo',
  ownerUsername: 'instinct',
  title: 'Full body · 6 weeks',
  description: 'Four days a week, logged week by week.',
  defaultWeightUnit: 'kg',
  weeks: WEEKS.length,
  exercises,
  createdBy: 'coach',
  createdAt: ago(50),
  updatedAt: ago(2),
  progress: Object.fromEntries(WEEKS.map((week) => [
    week.key,
    exercises
      .filter((exercise) => SHAPE[week.volume].some(([name]) => name === exercise.name))
      .map((exercise) => exercise.id),
  ])),
  sessions: WEEKS.map((week) => ({
    id: `sess-${week.key}`,
    weekKey: week.key,
    day: 'Full body',
    startedAt: ago(week.daysAgo),
    endedAt: new Date(NOW - week.daysAgo * DAY + 62 * 60_000).toISOString(),
  })),
  exerciseLogs: Object.fromEntries(WEEKS.map((week) => [
    week.key,
    Object.fromEntries(SHAPE[week.volume].map(([name, count, weight, reps]) => [
      idOf(name),
      { setEntries: setList(count, weight, reps), updatedAt: ago(week.daysAgo) },
    ])),
  ])),
};

const accounts = [
  {
    id: 'user_instinct',
    username: 'instinct',
    displayName: 'instinct',
    role: 'member',
    gender: 'male',
    weightUnitPreference: 'kg',
    bodyWeightHistory: [
      { date: new Date(NOW - 28 * DAY).toISOString().slice(0, 10), weight: 80.4, unit: 'kg' },
      { date: new Date(NOW - 1 * DAY).toISOString().slice(0, 10), weight: 79.6, unit: 'kg' },
    ],
    // He follows his own programme, which is the case that used to get beginner rules.
    trainingProfile: {
      experience: 'six-to-24-months',
      programme: 'following',
      coreLifts: { squat: { weight: '110', unit: 'kg', reps: '5' } },
      answeredAt: ago(30),
    },
  },
];

const scenario = {
  username: 'instinct',
  accounts,
  settings: [{ id: 'app', defaultTheme: 'volt' }],
  plans: [plan],
};

const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/scripts/theme-preview/index.html';
  const file = path.join(root, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(5201, '127.0.0.1', resolve));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
page.on('pageerror', (error) => console.log('PAGEERROR', String(error).slice(0, 400)));
await page.evaluateOnNewDocument((payload) => {
  window.__PREVIEW_SCENARIO = payload;
}, scenario);

const URL_BASE = 'http://127.0.0.1:5201/scripts/theme-preview/index.html';
const TABS = { progress: ['التقدم', 'Progress'] };

const readout = async () => page.evaluate(() => {
  const text = (selector) => document.querySelector(selector)?.textContent?.trim() || null;
  const stat = (id) => {
    const node = document.querySelector(`[data-testid="${id}"]`);
    if (!node) return null;
    return {
      label: node.querySelector('p')?.textContent?.trim() || null,
      value: node.querySelector('bdi')?.textContent?.trim() || null,
      change: node.getAttribute('data-change'),
    };
  };
  return {
    heading: text('[data-testid="progress-overview"] h2'),
    switch: [...document.querySelectorAll('[data-testid="progress-period-switch"] button')]
      .map((b) => `${b.textContent.trim()}${b.getAttribute('aria-selected') === 'true' ? ' (on)' : ''}`),
    stats: [stat('stat-workouts'), stat('stat-volume'), stat('stat-sets')],
    versus: text('[data-testid="progress-vs"]'),
    mapSets: text('[data-testid="progress-map"] .gym-num'),
    lines: [...document.querySelectorAll('[data-testid="progress-lines"] > div')]
      .map((node) => `${node.getAttribute('data-tone')}: ${node.textContent.replace(/\s+/g, ' ').trim()}`),
    focusMode: document.querySelector('[data-testid="focus-panel"]')?.getAttribute('data-mode'),
    focusItems: [...document.querySelectorAll('[data-testid="focus-panel"] li')]
      .map((node) => node.getAttribute('data-testid')),
    setupCard: Boolean(document.querySelector('[data-testid="training-setup"]')),
  };
});

/** Reset scroll and wait for every image the body plates need, before any capture. */
const settle = async () => {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollLeft = 0;
    document.body.scrollLeft = 0;
  });
  await page.evaluate(async () => {
    const images = [...document.images];
    await Promise.all(images.map((image) => (image.complete
      ? Promise.resolve()
      : new Promise((resolve) => { image.onload = resolve; image.onerror = resolve; }))));
    await Promise.all([...document.querySelectorAll('svg image')].map((image) => (
      typeof image.decode === 'function' ? image.decode().catch(() => undefined) : undefined
    )));
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  // Force the SVG through a composited layer and back: a filter or mask that was rasterised
  // before its image arrived stays cached until the element is re-composited, which is why
  // a warm capture alone can keep returning the untinted body.
  await page.evaluate(async () => {
    const svgs = [...document.querySelectorAll('[data-testid="progress-map"] svg')];
    for (const svg of svgs) svg.style.transform = 'translateZ(0)';
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (const svg of svgs) svg.style.transform = '';
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
};

/**
 * Screenshot one element by its page rectangle, with a few pixels of margin. An element shot
 * of a box that reaches the viewport edge loses the first or last letters of its own text.
 */
const clipShot = async (selector, file, pad = 10) => {
  await settle();
  const rect = await page.evaluate((sel) => {
    const node = document.querySelector(sel);
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return { x: box.left + window.scrollX, y: box.top + window.scrollY, width: box.width, height: box.height };
  }, selector);
  if (!rect) return false;
  // A throwaway capture first: the plates are painted through SVG masks that Chrome
  // rasterises lazily, and the first shot of a cold page can catch the grey body. Warming
  // the same rectangle and then shooting again is what makes the tint appear every time.
  await page.screenshot({
    path: '/tmp/warm-shot.png',
    clip: {
      x: Math.max(0, rect.x - pad),
      y: Math.max(0, rect.y - pad),
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    },
    captureBeyondViewport: false,
  });
  await new Promise((resolve) => setTimeout(resolve, 900));
  await page.screenshot({
    path: '/tmp/warm-shot-2.png',
    clip: {
      x: Math.max(0, rect.x - pad),
      y: Math.max(0, rect.y - pad),
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    },
    captureBeyondViewport: false,
  });
  await new Promise((resolve) => setTimeout(resolve, 900));
  await page.screenshot({
    path: file,
    clip: {
      x: Math.max(0, rect.x - pad),
      y: Math.max(0, rect.y - pad),
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    },
    captureBeyondViewport: false,
  });
  return true;
};

await page.addStyleTag({ content: 'html, body { overflow-x: hidden !important; }' });

for (const lang of ['en', 'ar']) {
  await page.setViewport({ width: 430, height: 2600, deviceScaleFactor: 2 });
  await page.goto(`${URL_BASE}#${lang}`, { waitUntil: 'networkidle0' });
  await page.evaluate((l) => localStorage.setItem('love_app_lang', l), lang);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((resolve) => setTimeout(resolve, 600));

  await page.waitForFunction(
    (labels) => [...document.querySelectorAll('button')]
      .some((node) => labels.includes((node.textContent || '').trim())),
    { timeout: 15000 },
    TABS.progress,
  ).catch(() => console.log('PROGRESS TAB NEVER APPEARED'));
  const clicked = await page.evaluate((labels) => {
    const button = [...document.querySelectorAll('button')]
      .find((node) => labels.includes((node.textContent || '').trim()));
    if (!button) return false;
    button.click();
    return true;
  }, TABS.progress);
  if (!clicked) console.log('PROGRESS TAB NOT FOUND');
  await page.waitForSelector('[data-testid="progress-overview"]', { timeout: 15000 })
    .catch(() => console.log('PROGRESS OVERVIEW NEVER APPEARED'));
  await new Promise((resolve) => setTimeout(resolve, 900));

  // The first capture of a fresh browser session is the one that comes back without the SVG
  // mask tint, whatever element it is. Spend that capture on the whole page once, so every
  // real shot after it comes from a browser that has already rasterised a filter.
  await page.screenshot({ path: '/tmp/warmup-page.png' });

  for (const period of [7, 30]) {
    const switched = await page.evaluate((days) => {
      const button = document.querySelector(`[data-testid="progress-period-${days}"]`);
      if (!button) return false;
      button.click();
      return true;
    }, period);
    if (!switched) console.log('PERIOD SWITCH NOT FOUND', period);
    await page.evaluate(() => new Promise((resolve) => {
      let frames = 0;
      const tick = () => { frames += 1; if (frames >= 3) resolve(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }));
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const sectionFile = path.join(outDir, `progress-${period}d-${lang}.png`);
    if (await clipShot('[data-testid="progress-overview"]', sectionFile)) console.log('shot', sectionFile);

    const linesFile = path.join(outDir, `lines-${period}d-${lang}.png`);
    if (await clipShot('[data-testid="progress-lines"]', linesFile, 12)) console.log('shot', linesFile);

    const mapFile = path.join(outDir, `map-${period}d-${lang}.png`);
    if (await clipShot('[data-testid="progress-map"]', mapFile)) console.log('shot', mapFile);

    const panelFile = path.join(outDir, `focus-${period}d-${lang}.png`);
    if (await clipShot('[data-testid="focus-panel"]', panelFile)) console.log('shot', panelFile);

    console.log(JSON.stringify({ lang, period, readout: await readout() }, null, 1));
  }
}

await browser.close();
server.close();
