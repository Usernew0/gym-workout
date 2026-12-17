/**
 * Two measurements in one run.
 *
 * 1. Coverage: renders each muscle's mask alone and counts the pixels it covers on each side
 *    of the plate's centre line. A bilateral muscle that is close to 50/50 fills both halves;
 *    one that is lopsided does not fill the painted muscle.
 * 2. The grey English 7-day map: tries three cheap mutations (hide/show the view, select a
 *    muscle, re-mount the mask image) and shoots the map after each, so we can see which one
 *    makes the tint appear.
 *
 * Usage: node scripts/mask-coverage-audit.mjs [outDir]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
const outDir = process.argv[2] || '/tmp/mask-audit';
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
await new Promise((resolve) => server.listen(5209, '127.0.0.1', resolve));

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (d) => new Date(NOW - d * DAY).toISOString();
const setList = (n, w, r = '8') => Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, weight: w, reps: r, unit: 'kg' }));
const idOf = (name) => name.toLowerCase().replace(/[^a-z]+/g, '-');

// One exercise per muscle the catalogue can reach, so every mask that can exist does exist.
const SHAPE = [
  ['Barbell Bench Press', 5, '80', '8'],
  ['Incline Barbell Bench Press', 4, '70', '8'],
  ['Overhead Press', 4, '45', '8'],
  ['Lateral Raise', 4, '12', '12'],
  ['Cable Triceps Pushdown', 4, '30', '10'],
  ['Lat Pulldown', 4, '60', '10'],
  ['Seated Cable Row', 4, '55', '10'],
  ['Barbell Curl', 4, '30', '10'],
  ['Back Squat', 4, '110', '6'],
  ['Romanian Deadlift', 4, '90', '8'],
  ['Leg Curl', 4, '45', '12'],
  ['Hip Thrust', 4, '90', '10'],
  ['Standing Calf Raise', 4, '60', '12'],
  ['Face Pull', 4, '25', '15'],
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
await page.setViewport({ width: 430, height: 2600, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5209/scripts/theme-preview/index.html#en', { waitUntil: 'networkidle0' });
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
  console.log('shot', name);
};

await shoot('01-en-7d-as-loaded');

// Mutation 1: hide and show each view, which forces the whole SVG subtree to repaint.
await page.evaluate(async () => {
  const svgs = [...document.querySelectorAll('[data-testid="progress-map"] svg')];
  for (const svg of svgs) svg.style.visibility = 'hidden';
  await new Promise((r) => requestAnimationFrame(r));
  for (const svg of svgs) svg.style.visibility = '';
});
await new Promise((r) => setTimeout(r, 800));
await shoot('02-en-7d-after-visibility-toggle');

// Mutation 2: select and deselect a muscle, which re-renders BodyMap through React.
await page.evaluate(async () => {
  const button = [...document.querySelectorAll('[data-testid="progress-map"] button')][0];
  button?.click();
});
await new Promise((r) => setTimeout(r, 600));
await page.evaluate(async () => {
  const button = [...document.querySelectorAll('[data-testid="progress-map"] button')][0];
  button?.click();
});
await new Promise((r) => setTimeout(r, 800));
await shoot('03-en-7d-after-react-render');

// Coverage: every mask's covered pixels either side of the centre line.
const coverage = await page.evaluate(async () => {
  // The plate's own centre line, not the viewBox centre: FRONT_PLATE.mid is 262 and
  // BACK_PLATE.mid is 265 in BodyMap. Measuring against 267.5 put every muscle a few units
  // to the left of the axis and made symmetric masks look lopsided.
  const midOf = (view) => (view === 'front' ? 262 : 265);
  const splitOf = async (paths, MID) => {
    const canvas = document.createElement('canvas');
    canvas.width = 535;
    canvas.height = 1000;
    const context = canvas.getContext('2d');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 535 1000" width="535" height="1000">${
      paths.map((d) => `<path d="${d}" fill="#fff" fill-rule="evenodd"/>`).join('')
    }</svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => undefined);
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let left = 0;
    let right = 0;
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if (data[(y * canvas.width + x) * 4 + 3] < 40) continue;
        if (x < MID) left += 1; else right += 1;
      }
    }
    URL.revokeObjectURL(url);
    const total = left + right;
    return total === 0 ? null : {
      leftPct: Math.round((left / total) * 1000) / 10,
      rightPct: Math.round((right / total) * 1000) / 10,
      pixels: total,
    };
  };

  const out = {};
  for (const view of ['front', 'back']) {
    const svgs = [...document.querySelectorAll('[data-testid="progress-map"] svg')];
    const svg = svgs[view === 'front' ? 0 : 1];
    if (!svg) continue;
    const rows = [];
    for (const mask of [...svg.querySelectorAll('mask')]) {
      if (!mask.id.startsWith(`m-${view}-`)) continue;
      const muscle = mask.id.slice(`m-${view}-`.length);
      const paths = [...mask.querySelectorAll('path')];
      const boxes = paths.map((p) => p.getBBox());
      const union = boxes.reduce((acc, b) => (acc
        ? {
          x: Math.min(acc.x, b.x), y: Math.min(acc.y, b.y),
          x2: Math.max(acc.x + b.width, b.x + b.width),
          y2: Math.max(acc.y + b.height, b.y + b.height),
        }
        : { x: b.x, y: b.y, x2: b.x + b.width, y2: b.y + b.height }), null);
      if (!union) continue;
      rows.push({
        muscle,
        paths: paths.length,
        bbox: [Math.round(union.x), Math.round(union.y), Math.round(union.x2), Math.round(union.y2)],
        width: Math.round(union.x2 - union.x),
        height: Math.round(union.y2 - union.y),
        split: await splitOf(paths.map((p) => p.getAttribute('d')), midOf(view)),
      });
    }
    out[view] = rows;
  }
  return out;
});

for (const [view, rows] of Object.entries(coverage)) {
  console.log(`\n== ${view} ==`);
  for (const row of rows) {
    const split = row.split
      ? `left ${String(row.split.leftPct).padStart(5)}%  right ${String(row.split.rightPct).padStart(5)}%  px ${row.split.pixels}`
      : 'NO PIXELS';
    console.log(`${row.muscle.padEnd(12)} ${String(row.width).padStart(4)}x${String(row.height).padEnd(4)} ${split}`);
  }
}
fs.writeFileSync(path.join(outDir, 'coverage.json'), JSON.stringify(coverage, null, 1));

// Extent: how much of the painted body the union of all muscle masks leaves untinted.
// This is the only "whole muscle" question the unlabelled plates can answer: the art has no
// per-muscle ground truth, but it does have a silhouette, and a muscle whose tint stops short
// shows up as painted body pixels no mask reaches.
const extent = await page.evaluate(async () => {
  const load = (src) => new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
  const out = {};
  for (const view of ['front', 'back']) {
    const svg = [...document.querySelectorAll('[data-testid="progress-map"] svg')][view === 'front' ? 0 : 1];
    if (!svg) continue;
    const plate = svg.querySelector('image');
    if (!plate) continue;
    const box = {
      x: Number(plate.getAttribute('x') || 0),
      y: Number(plate.getAttribute('y') || 0),
      w: Number(plate.getAttribute('width')),
      h: Number(plate.getAttribute('height')),
    };
    const href = plate.getAttribute('href') || plate.getAttribute('xlink:href');
    const image = await load(href);

    const body = document.createElement('canvas');
    body.width = 535; body.height = 1000;
    const bodyCtx = body.getContext('2d');
    bodyCtx.drawImage(image, box.x, box.y, box.w, box.h);
    const bodyData = bodyCtx.getImageData(0, 0, 535, 1000).data;

    const masks = document.createElement('canvas');
    masks.width = 535; masks.height = 1000;
    const maskCtx = masks.getContext('2d');
    maskCtx.fillStyle = '#fff';
    for (const mask of [...svg.querySelectorAll('mask')]) {
      if (!mask.id.startsWith(`m-${view}-`)) continue;
      for (const p of [...mask.querySelectorAll('path')]) {
        maskCtx.fill(new Path2D(p.getAttribute('d')));
      }
    }
    const maskData = maskCtx.getImageData(0, 0, 535, 1000).data;

    let painted = 0;
    let covered = 0;
    const bands = new Map();
    for (let y = 0; y < 1000; y += 1) {
      for (let x = 0; x < 535; x += 1) {
        const i = (y * 535 + x) * 4;
        if (bodyData[i + 3] < 40) continue;
        painted += 1;
        if (maskData[i + 3] >= 40) { covered += 1; continue; }
        const band = Math.floor(y / 25) * 25;
        bands.set(band, (bands.get(band) || 0) + 1);
      }
    }
    out[view] = {
      painted,
      covered,
      uncoveredPct: Math.round(((painted - covered) / painted) * 1000) / 10,
      worstBands: [...bands.entries()]
        .sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([y, n]) => ({ y, n })),
    };
  }
  return out;
});

for (const [view, row] of Object.entries(extent)) {
  console.log(`\n== extent ${view} == painted ${row.painted}  covered ${row.covered}  untinted ${row.uncoveredPct}%`);
  console.log('  worst bands (y, untinted px):', row.worstBands.map((b) => `${b.y}:${b.n}`).join('  '));
}
fs.writeFileSync(path.join(outDir, 'extent.json'), JSON.stringify(extent, null, 1));

// Fit: per muscle, how much of its own mask lands on painted body. A trace that drifts off the
// art shows up here as mask pixels on transparent background, muscle by muscle.
const fit = await page.evaluate(async () => {
  const load = (src) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
  const out = {};
  for (const view of ['front', 'back']) {
    const svg = [...document.querySelectorAll('[data-testid="progress-map"] svg')][view === 'front' ? 0 : 1];
    if (!svg) continue;
    const plate = svg.querySelector('image');
    const box = {
      x: Number(plate.getAttribute('x') || 0),
      y: Number(plate.getAttribute('y') || 0),
      w: Number(plate.getAttribute('width')),
      h: Number(plate.getAttribute('height')),
    };
    const image = await load(plate.getAttribute('href') || plate.getAttribute('xlink:href'));
    const body = document.createElement('canvas');
    body.width = 535; body.height = 1000;
    const bodyCtx = body.getContext('2d');
    bodyCtx.drawImage(image, box.x, box.y, box.w, box.h);
    const bodyData = bodyCtx.getImageData(0, 0, 535, 1000).data;

    const rows = [];
    for (const mask of [...svg.querySelectorAll('mask')]) {
      if (!mask.id.startsWith(`m-${view}-`)) continue;
      const paths = [...mask.querySelectorAll('path')].map((p) => p.getAttribute('d'));
      const canvas = document.createElement('canvas');
      canvas.width = 535; canvas.height = 1000;
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      for (const d of paths) context.fill(new Path2D(d));
      const data = context.getImageData(0, 0, 535, 1000).data;
      let maskPx = 0;
      let onBody = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 40) continue;
        maskPx += 1;
        if (bodyData[i + 3] >= 40) onBody += 1;
      }
      rows.push({
        muscle: mask.id.slice(`m-${view}-`.length),
        maskPx,
        onBodyPct: maskPx === 0 ? 0 : Math.round((onBody / maskPx) * 1000) / 10,
      });
    }
    out[view] = rows.sort((a, b) => a.onBodyPct - b.onBodyPct);
  }
  return out;
});

for (const [view, rows] of Object.entries(fit)) {
  console.log(`\n== fit ${view} == mask pixels sitting on painted body`);
  for (const row of rows) console.log(`  ${row.muscle.padEnd(12)} ${String(row.onBodyPct).padStart(6)}%  of ${row.maskPx} px`);
}
fs.writeFileSync(path.join(outDir, 'fit.json'), JSON.stringify(fit, null, 1));

await browser.close();
server.close();
