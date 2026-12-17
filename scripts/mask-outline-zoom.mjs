/**
 * Renders each muscle's traced outline over the plate art in a standalone SVG with an exact
 * viewBox, so a crop is the box asked for and not an estimate of the page geometry.
 *
 * Usage: node scripts/mask-outline-zoom.mjs [outDir] [tag]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
const outDir = process.argv[2] || '/tmp/mask-zoom';
const tag = process.argv[3] || '';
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
await new Promise((resolve) => server.listen(5213, '127.0.0.1', resolve));

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (d) => new Date(NOW - d * DAY).toISOString();
const setList = (n, w, r = '8') => Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, weight: w, reps: r, unit: 'kg' }));
const idOf = (name) => name.toLowerCase().replace(/[^a-z]+/g, '-');

const SHAPE = [
  ['Barbell Bench Press', 5, '80', '8'],
  ['Overhead Press', 4, '45', '8'],
  ['Barbell Curl', 4, '30', '10'],
  ['Back Squat', 4, '110', '6'],
  ['Hip Thrust', 4, '90', '10'],
  ['Standing Calf Raise', 4, '60', '12'],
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
page.on('pageerror', (error) => console.log('PAGEERROR', String(error).slice(0, 300)));
await page.evaluateOnNewDocument((payload) => { window.__PREVIEW_SCENARIO = payload; },
  { username: 'instinct', accounts, settings: [{ id: 'app', defaultTheme: 'volt' }], plans: [plan] });
await page.setViewport({ width: 460, height: 2600, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5213/scripts/theme-preview/index.html#en', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('love_app_lang', 'en'));
await page.reload({ waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 900));
await page.evaluate(() => {
  [...document.querySelectorAll('button')].find((n) => (n.textContent || '').trim() === 'Progress')?.click();
});
await new Promise((r) => setTimeout(r, 900));
await page.evaluate(() => { document.querySelector('[data-testid="progress-period-7"]')?.click(); });
await new Promise((r) => setTimeout(r, 1400));

const scene = await page.evaluate(() => {
  const out = {};
  const svgs = [...document.querySelectorAll('[data-testid="progress-map"] svg')];
  ['front', 'back'].forEach((view, i) => {
    const svg = svgs[i];
    if (!svg) return;
    const images = [...svg.querySelectorAll('image')];
    const maskImage = images[0];
    const artImage = images[1] || images[0];
    const musclePaths = {};
    for (const mask of [...svg.querySelectorAll('mask')]) {
      if (!mask.id.startsWith(`m-${view}-`)) continue;
      musclePaths[mask.id.slice(`m-${view}-`.length)] = [...mask.querySelectorAll('path')].map((p) => p.getAttribute('d'));
    }
    out[view] = {
      mask: new URL(maskImage.getAttribute('href'), location.href).href,
      art: new URL(artImage.getAttribute('href'), location.href).href,
      rect: {
        x: Number(maskImage.getAttribute('x') || 0),
        y: Number(maskImage.getAttribute('y') || 0),
        w: Number(maskImage.getAttribute('width')),
        h: Number(maskImage.getAttribute('height')),
      },
      musclePaths,
    };
  });
  return out;
});

// Crop boxes in plate units: the mask bbox padded, worked out from the paths themselves.
const targets = [
  ['front', 'neck'],
  ['back', 'neck'],
  ['back', 'adductors'],
  ['front', 'adductors'],
];

for (const [view, muscle] of targets) {
  const data = scene[view];
  if (!data || !data.musclePaths[muscle]) { console.log('missing', view, muscle); continue; }
  const box = await page.evaluate(async (payload) => {
    const { paths } = payload;
    const svgNs = 'http://www.w3.org/2000/svg';
    const measure = document.createElementNS(svgNs, 'svg');
    measure.setAttribute('width', '0');
    measure.setAttribute('height', '0');
    measure.style.position = 'absolute';
    document.body.appendChild(measure);
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const d of paths) {
      const p = document.createElementNS(svgNs, 'path');
      p.setAttribute('d', d);
      measure.appendChild(p);
      const b = p.getBBox();
      minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.width); maxY = Math.max(maxY, b.y + b.height);
    }
    measure.remove();
    return { minX, minY, maxX, maxY };
  }, { paths: data.musclePaths[muscle] });

  const pad = Math.max(14, (box.maxX - box.minX) * 0.35);
  const crop = {
    x: box.minX - pad, y: box.minY - pad,
    w: (box.maxX - box.minX) + pad * 2, h: (box.maxY - box.minY) + pad * 2,
  };
  const width = 720;

  const html = `<html><body style="margin:0;background:#fff">${''}
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${crop.x} ${crop.y} ${crop.w} ${crop.h}" width="${width}" height="${Math.round((width * crop.h) / crop.w)}">
  <rect x="0" y="0" width="535" height="1000" fill="#ffffff"/>
  <image href="${data.art}" x="${data.rect.x}" y="${data.rect.y}" width="${data.rect.w}" height="${data.rect.h}"/>
  ${data.musclePaths[muscle].map((d) => `<path d="${d}" fill="rgba(255,0,51,0.18)" stroke="#ff0033" stroke-width="${Math.max(0.35, crop.w / 240)}" stroke-linejoin="round"/>`).join('')}
</svg></body></html>`;

  const shot = await browser.newPage();
  await shot.setViewport({ width, height: Math.round((width * crop.h) / crop.w), deviceScaleFactor: 1 });
  await shot.setContent(html, { waitUntil: 'networkidle0' });
  const name = `${view}-${muscle}${tag ? `-${tag}` : ''}`;
  await shot.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });
  console.log('shot', name, `crop ${Math.round(crop.w)}x${Math.round(crop.h)} units`);
  await shot.close();
}

await browser.close();
server.close();
