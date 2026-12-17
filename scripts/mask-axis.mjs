/**
 * Finds each plate's true mirror axis from the silhouette itself, then measures every muscle
 * mask against it: how much of the mask sits on the body, and how evenly it falls either side
 * of the body's own axis. Also prints the inner-thigh edge of the back plate so the adductor
 * outline can follow the painted thigh instead of the gap between the legs.
 *
 * Usage: node scripts/mask-axis.mjs [outDir]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
const outDir = process.argv[2] || '/tmp/mask-axis';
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
await new Promise((resolve) => server.listen(5219, '127.0.0.1', resolve));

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
await page.evaluateOnNewDocument((payload) => { window.__PREVIEW_SCENARIO = payload; },
  { username: 'instinct', accounts, settings: [{ id: 'app', defaultTheme: 'volt' }], plans: [plan] });
await page.setViewport({ width: 460, height: 2600, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:5219/scripts/theme-preview/index.html#en', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('love_app_lang', 'en'));
await page.reload({ waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => {
  [...document.querySelectorAll('button')].find((n) => (n.textContent || '').trim() === 'Progress')?.click();
});
await new Promise((r) => setTimeout(r, 1200));

const result = await page.evaluate(async () => {
  const svgs = [...document.querySelectorAll('[data-testid="progress-map"] svg')];
  const load = (src) => new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image); image.onerror = reject;
    image.src = new URL(src, location.href).href;
  });
  const out = {};

  for (const [index, view] of ['front', 'back'].entries()) {
    const svg = svgs[index];
    if (!svg) continue;
    const images = [...svg.querySelectorAll('image')];
    const maskImage = images[0];
    const rect = {
      x: Number(maskImage.getAttribute('x') || 0),
      y: Number(maskImage.getAttribute('y') || 0),
      w: Number(maskImage.getAttribute('width')),
      h: Number(maskImage.getAttribute('height')),
    };
    const image = await load(maskImage.getAttribute('href'));
    const canvas = document.createElement('canvas');
    canvas.width = 535; canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h);
    const body = ctx.getImageData(0, 0, 535, 1000).data;

    // True mirror axis: the x that best maps the silhouette onto itself.
    let best = { axis: 0, iou: 0 };
    for (let axis = 250; axis <= 285; axis += 0.5) {
      let both = 0; let either = 0;
      for (let y = 0; y < 1000; y += 2) {
        for (let x = 60; x < 480; x += 2) {
          const a = body[(y * 535 + x) * 4 + 3] >= 40;
          const mx = Math.round(axis * 2 - x);
          if (mx < 0 || mx >= 535) continue;
          const b = body[(y * 535 + mx) * 4 + 3] >= 40;
          if (a || b) either += 1;
          if (a && b) both += 1;
        }
      }
      const iou = either === 0 ? 0 : both / either;
      if (iou > best.iou) best = { axis, iou: Math.round(iou * 1000) / 1000 };
    }

    const muscles = [];
    for (const mask of [...svg.querySelectorAll('mask')]) {
      if (!mask.id.startsWith(`m-${view}-`)) continue;
      const paths = [...mask.querySelectorAll('path')].map((p) => p.getAttribute('d'));
      const canvas2 = document.createElement('canvas');
      canvas2.width = 535; canvas2.height = 1000;
      const ctx2 = canvas2.getContext('2d');
      ctx2.fillStyle = '#fff';
      for (const d of paths) ctx2.fill(new Path2D(d));
      const data = ctx2.getImageData(0, 0, 535, 1000).data;
      let maskPx = 0; let onBody = 0; let left = 0; let right = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 40) continue;
        maskPx += 1;
        const x = (i / 4) % 535;
        if (body[i + 3] >= 40) onBody += 1;
        if (x < best.axis) left += 1; else right += 1;
      }
      muscles.push({
        muscle: mask.id.slice(`m-${view}-`.length),
        maskPx,
        onBodyPct: maskPx ? Math.round((onBody / maskPx) * 1000) / 10 : 0,
        leftPct: maskPx ? Math.round((left / maskPx) * 1000) / 10 : 0,
        rightPct: maskPx ? Math.round((right / maskPx) * 1000) / 10 : 0,
        paths,
      });
    }

    // Inner thigh edge of the back plate: left leg's right edge and right leg's left edge.
    const edges = [];
    if (view === 'back') {
      for (let y = 526; y <= 634; y += 4) {
        let leftInner = null;
        let rightInner = null;
        let prev = false;
        for (let x = 150; x < 380; x += 1) {
          const solid = body[(y * 535 + x) * 4 + 3] >= 40;
          if (prev && !solid) leftInner = x - 1;
          if (!prev && solid && leftInner !== null && rightInner === null) rightInner = x;
          prev = solid;
        }
        if (leftInner !== null && rightInner !== null) edges.push({ y, leftInner, rightInner });
      }
    }

    out[view] = { axis: best, rect, muscles, edges };
  }
  return out;
});

for (const [view, data] of Object.entries(result)) {
  console.log(`\n== ${view} == body axis x=${data.axis.axis} (silhouette self-overlap ${data.axis.iou})`);
  for (const m of [...data.muscles].sort((a, b) => a.onBodyPct - b.onBodyPct)) {
    console.log(`  ${m.muscle.padEnd(11)} onBody ${String(m.onBodyPct).padStart(6)}%  split ${String(m.leftPct).padStart(5)}/${String(m.rightPct).padStart(5)}  px ${m.maskPx}`);
  }
}
if (result.back) {
  console.log('\n== back inner thigh edge (viewBox units) ==');
  console.log(JSON.stringify(result.back.edges.map((e) => [e.y, e.leftInner, e.rightInner])));
}
fs.writeFileSync(path.join(outDir, 'axis.json'), JSON.stringify(result, null, 1));

await browser.close();
server.close();
