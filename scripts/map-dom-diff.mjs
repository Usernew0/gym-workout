/**
 * Dumps the body map's SVG structure for a given language and period, so the tinted Arabic
 * case and the grey English case can be compared element by element.
 *
 * Usage: node scripts/map-dom-diff.mjs
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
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
await new Promise((resolve) => server.listen(5206, '127.0.0.1', resolve));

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
  exerciseLogs: { w1: Object.fromEntries(SHAPE.map(([name, count, weight, reps]) => [idOf(name), { setEntries: setList(count, weight, reps), updatedAt: ago(2) }])) },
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

const dump = async (lang) => {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((payload) => { window.__PREVIEW_SCENARIO = payload; },
    { username: 'instinct', accounts, settings: [{ id: 'app', defaultTheme: 'volt' }], plans: [plan] });
  await page.setViewport({ width: 430, height: 2600, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:5206/scripts/theme-preview/index.html#${lang}`, { waitUntil: 'networkidle0' });
  await page.evaluate((l) => localStorage.setItem('love_app_lang', l), lang);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 800));
  await page.evaluate(() => {
    const labels = ['التقدم', 'Progress'];
    const button = [...document.querySelectorAll('button')].find((n) => labels.includes((n.textContent || '').trim()));
    button?.click();
  });
  await new Promise((r) => setTimeout(r, 900));
  await page.evaluate(() => {
    document.querySelector('[data-testid="progress-period-7"]')?.click();
  });
  await new Promise((r) => setTimeout(r, 1200));

  const info = await page.evaluate(() => {
    const map = document.querySelector('[data-testid="progress-map"]');
    const svgs = [...map.querySelectorAll('svg')];
    return {
      dir: getComputedStyle(map).direction,
      svgCount: svgs.length,
      perSvg: svgs.map((svg) => {
        const box = svg.getBoundingClientRect();
        const tintGroups = [...svg.querySelectorAll('g[opacity]')].map((g) => ({
          opacity: g.getAttribute('opacity'),
          mask: g.getAttribute('mask'),
          children: g.children.length,
        }));
        const masks = [...svg.querySelectorAll('mask')].map((m) => ({
          id: m.id,
          children: m.children.length,
          firstTag: m.firstElementChild?.tagName,
        }));
        const filtered = [...svg.querySelectorAll('[filter]')].map((n) => `${n.tagName}:${n.getAttribute('filter')}`);
        return {
          width: Math.round(box.width),
          height: Math.round(box.height),
          tintGroups,
          masks,
          filtered: filtered.slice(0, 8),
          imageHrefs: [...svg.querySelectorAll('image')].map((i) => ({
            href: (i.getAttribute('href') || i.getAttribute('xlink:href') || '').split('/').pop(),
            w: i.getAttribute('width'),
            h: i.getAttribute('height'),
            complete: i instanceof SVGImageElement ? i.getBoundingClientRect().width : null,
          })),
        };
      }),
    };
  });
  await page.close();
  return info;
};

const en = await dump('en');
const ar = await dump('ar');
console.log('EN', JSON.stringify(en, null, 1).slice(0, 4000));
console.log('AR', JSON.stringify(ar, null, 1).slice(0, 4000));

await browser.close();
server.close();
