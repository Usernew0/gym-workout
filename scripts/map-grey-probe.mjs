/**
 * Probes the English 7-day grey map: is the tint in the DOM but never painted, or absent?
 *
 * Loads the English 7-day progress tab, shoots the map, then forces the mask images to
 * re-resolve and shoots again. If the second shot is tinted, the cause is a stale paint of
 * the mask image, not the data or the markup.
 *
 * Usage: node scripts/map-grey-probe.mjs [outDir]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
const outDir = process.argv[2] || '/tmp/grey-probe';
fs.mkdirSync(outDir, { recursive: true });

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
await new Promise((resolve) => server.listen(5207, '127.0.0.1', resolve));

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (d) => new Date(NOW - d * DAY).toISOString();
const setList = (n, w, r = '8') => Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, weight: w, reps: r, unit: 'kg' }));
const idOf = (name) => name.toLowerCase().replace(/[^a-z]+/g, '-');

const SHAPE = [
  ['Barbell Bench Press', 5, '82.5', '8'],
  ['Overhead Press', 3, '45', '8'],
  ['Lateral Raise', 3, '12', '12'],
  ['Lat Pulldown', 4, '60', '10'],
  ['Back Squat', 4, '110', '6'],
];
const exercises = SHAPE.map(([name]) => ({ id: idOf(name), name, day: 'Full body' }));
const plan = {
  id: 'p1', ownerUsername: 'instinct', title: 'Full body', weeks: 2,
  exercises, createdBy: 'coach', createdAt: ago(20), updatedAt: ago(2),
  progress: { w1: exercises.map((e) => e.id) },
  sessions: [{ id: 's1', weekKey: 'w1', day: 'Full body', startedAt: ago(2), endedAt: ago(2) }],
  exerciseLogs: {
    w1: Object.fromEntries(SHAPE.map(([name, count, weight, reps]) => [
      idOf(name), { setEntries: setList(count, weight, reps), updatedAt: ago(2) },
    ])),
  },
};
const accounts = [{
  id: 'user_instinct', username: 'instinct', displayName: 'instinct', role: 'member', gender: 'male',
  weightUnitPreference: 'kg',
  bodyWeightHistory: [{ date: new Date(NOW - 2 * DAY).toISOString().slice(0, 10), weight: 80, unit: 'kg' }],
  trainingProfile: { experience: 'six-to-24-months', programme: 'following', answeredAt: ago(30) },
}];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.evaluateOnNewDocument((payload) => { window.__PREVIEW_SCENARIO = payload; },
  { username: 'instinct', accounts, settings: [{ id: 'app', defaultTheme: 'volt' }], plans: [plan] });
await page.setViewport({ width: 430, height: 2600, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5207/scripts/theme-preview/index.html#en', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('love_app_lang', 'en'));
await page.reload({ waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 900));
await page.evaluate(() => {
  const labels = ['التقدم', 'Progress'];
  [...document.querySelectorAll('button')].find((n) => labels.includes((n.textContent || '').trim()))?.click();
});
await new Promise((r) => setTimeout(r, 900));
await page.evaluate(() => { document.querySelector('[data-testid="progress-period-7"]')?.click(); });
await new Promise((r) => setTimeout(r, 1500));

const shoot = async (name) => {
  const rect = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="progress-map"]').getBoundingClientRect();
    return { x: box.left, y: box.top + window.scrollY, width: box.width, height: box.height };
  });
  await page.screenshot({
    path: path.join(outDir, `${name}.png`),
    clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    captureBeyondViewport: false,
  });
  // How many pixels of the plate are blue? 0 means no tint at all.
  const blue = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    const map = document.querySelector('[data-testid="progress-map"] svg');
    const xml = new XMLSerializer().serializeToString(map);
    const blob = new Blob([xml], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => undefined);
    canvas.width = image.width || 535;
    canvas.height = image.height || 1000;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let tinted = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (b > r + 25 && b > 120) tinted += 1;
    }
    return tinted;
  });
  console.log('shot', name, 'bluePixels', blue);
};

await shoot('en-7d-before');

// Force the mask images to resolve again, then re-shoot.
await page.evaluate(async () => {
  const images = [...document.querySelectorAll('[data-testid="progress-map"] mask image')];
  for (const image of images) {
    const href = image.getAttribute('href');
    image.setAttribute('href', '');
    await new Promise((r) => requestAnimationFrame(r));
    image.setAttribute('href', href);
  }
});
await new Promise((r) => setTimeout(r, 1500));
await shoot('en-7d-after-mask-refresh');

await browser.close();
server.close();
