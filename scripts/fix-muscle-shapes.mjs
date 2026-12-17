/**
 * Rebuilds three muscle outlines so each one fills the painted muscle on both sides of the
 * plate's own mirror axis.
 *
 * The axis is measured from the silhouette, not assumed: the front plate's silhouette maps onto
 * itself best about x=270 and the back plate's about x=268.5 (0.958 / 0.977 overlap).
 *
 *  - neck (front and back): the fuller half of the current outline is kept and mirrored, so the
 *    outline covers the whole neck instead of 68/32 or 60/40 of it.
 *  - adductors (back): the current outline sits in the gap between the legs, where there is no
 *    painted muscle (28% of it lands on the body). It is replaced by one strip down each inner
 *    thigh, taken from the silhouette's own inner-thigh edge and mirrored.
 *
 * Prints the new path data as JSON. Nothing is written to the source here.
 *
 * Usage: node scripts/fix-muscle-shapes.mjs [outFile]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'dist-preview');
const outFile = process.argv[2] || '/tmp/new-shapes.json';
const origFile = process.argv[3] || '';
const originals = origFile && fs.existsSync(origFile) ? JSON.parse(fs.readFileSync(origFile, 'utf8')) : {};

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
await new Promise((resolve) => server.listen(5221, '127.0.0.1', resolve));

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
await page.goto('http://127.0.0.1:5221/scripts/theme-preview/index.html#en', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('love_app_lang', 'en'));
await page.reload({ waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => {
  [...document.querySelectorAll('button')].find((n) => (n.textContent || '').trim() === 'Progress')?.click();
});
await new Promise((r) => setTimeout(r, 1200));

const built = await page.evaluate(async (originals) => {
  const AXIS = { front: 269.5, back: 269 };
  const svgs = [...document.querySelectorAll('[data-testid="progress-map"] svg')];

  // One ring per subpath: sampling a multi-subpath d with getPointAtLength runs straight from
  // the end of one subpath to the start of the next, which invents an edge that is not there.
  const sample = (d, step = 0.4) => {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    document.body.appendChild(svg);
    const rings = [];
    for (const part of d.split(/(?=M)/).filter((piece) => piece.trim())) {
      const el = document.createElementNS(svgNs, 'path');
      el.setAttribute('d', part);
      svg.appendChild(el);
      const length = el.getTotalLength();
      const points = [];
      for (let s = 0; s <= length; s += step) {
        const p = el.getPointAtLength(s);
        points.push([p.x, p.y]);
      }
      rings.push(points);
    }
    svg.remove();
    return rings;
  };

  const area = (poly) => {
    let sum = 0;
    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      sum += x1 * y2 - x2 * y1;
    }
    return sum / 2;
  };

  const clipHalf = (poly, axis, keepLeft) => {
    const inside = (p) => (keepLeft ? p[0] <= axis : p[0] >= axis);
    const out = [];
    for (let i = 0; i < poly.length; i += 1) {
      const current = poly[i];
      const next = poly[(i + 1) % poly.length];
      const inCurrent = inside(current);
      const inNext = inside(next);
      if (inCurrent) out.push(current);
      if (inCurrent !== inNext) {
        const t = (axis - current[0]) / (next[0] - current[0]);
        out.push([axis, current[1] + (next[1] - current[1]) * t]);
      }
    }
    return out;
  };

  const rdp = (points, epsilon) => {
    if (points.length < 3) return points;
    let index = -1;
    let max = 0;
    const [x1, y1] = points[0];
    const [x2, y2] = points[points.length - 1];
    for (let i = 1; i < points.length - 1; i += 1) {
      const [x, y] = points[i];
      const numerator = Math.abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1);
      const denominator = Math.hypot(y2 - y1, x2 - x1) || 1;
      const dist = numerator / denominator;
      if (dist > max) { max = dist; index = i; }
    }
    if (max > epsilon) {
      const left = rdp(points.slice(0, index + 1), epsilon);
      const right = rdp(points.slice(index), epsilon);
      return [...left.slice(0, -1), ...right];
    }
    return [points[0], points[points.length - 1]];
  };

  const round = (n) => Math.round(n * 10) / 10;
  // Catmull-Rom through the sampled ring, emitted as cubic beziers, so the outline stays a
  // curve like the rest of the file instead of a polygon with visible corners when zoomed.
  const toPath = (poly) => {
    const points = [...poly];
    if (points.length > 2
      && Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) < 0.01) {
      points.pop();
    }
    const n = points.length;
    if (n < 3) return '';
    const at = (i) => points[(i + n) % n];
    let d = `M ${round(points[0][0])} ${round(points[0][1])}`;
    for (let i = 0; i < n; i += 1) {
      const p0 = at(i - 1); const p1 = at(i); const p2 = at(i + 1); const p3 = at(i + 2);
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C ${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${round(p2[0])} ${round(p2[1])}`;
    }
    return `${d} Z`;
  };

  const mirror = (poly, axis) => poly.map(([x, y]) => [round(axis * 2 - x), y]);

  const out = {};
  for (const [index, view] of ['front', 'back'].entries()) {
    const svg = svgs[index];
    if (!svg) continue;
    const axis = AXIS[view];
    for (const muscle of ['neck']) {
      const mask = svg.querySelector(`mask#m-${view}-${muscle}`);
      if (!mask) continue;
      const d = originals[`${view}-${muscle}`]
        || [...mask.querySelectorAll('path')].map((p) => p.getAttribute('d')).join(' ');
      const rings = sample(d);
      // Walk the ring, cut it where it crosses the axis, and keep the chain with the larger
      // area. The rebuilt outline is that chain plus its mirror, so it touches the axis at two
      // points and nowhere else: no edge along the middle for the selection ring to stroke.
      const chainOf = (ring) => {
        const chains = [];
        let current = [];
        for (let i = 0; i < ring.length; i += 1) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          current.push(a);
          const sideA = a[0] - axis;
          const sideB = b[0] - axis;
          if ((sideA < 0 && sideB >= 0) || (sideA >= 0 && sideB < 0)) {
            const t = sideA / (sideA - sideB);
            const cross = [axis, a[1] + (b[1] - a[1]) * t];
            current.push(cross);
            chains.push(current);
            current = [cross];
          }
        }
        if (current.length > 1) chains.push(current);
        return chains.filter((chain) => chain.length > 2);
      };
      let half = null;
      let keepLeft = true;
      let best = 0;
      for (const ring of rings) {
        for (const chain of chainOf(ring)) {
          const size = Math.abs(area(chain));
          if (size > best) { best = size; half = chain; keepLeft = true; }
        }
      }
      // One closed ring, not two halves: a shared edge along the axis would be stroked by the
      // selection ring and draw a line down the middle of the muscle.
      const edge = rdp(half, 0.3);
      const ring = [...edge, ...mirror(edge, axis).reverse()];
      out[`${view}-${muscle}`] = {
        axis,
        kept: keepLeft ? 'left' : 'right',
        halfArea: Math.abs(round(area(half))),
        otherArea: null,
        d: toPath(ring),
      };
    }
  }

  // Adductors, back: one strip down each inner thigh, from the silhouette's own edge.
  const backSvg = svgs[1];
  if (backSvg) {
    const images = [...backSvg.querySelectorAll('image')];
    const maskImage = images[0];
    const rect = {
      x: Number(maskImage.getAttribute('x') || 0),
      y: Number(maskImage.getAttribute('y') || 0),
      w: Number(maskImage.getAttribute('width')),
      h: Number(maskImage.getAttribute('height')),
    };
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = new URL(maskImage.getAttribute('href'), location.href).href;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 535; canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h);
    const data = ctx.getImageData(0, 0, 535, 1000).data;
    const solid = (x, y) => data[(y * 535 + x) * 4 + 3] >= 40;

    const edges = [];
    for (let y = 528; y <= 618; y += 2) {
      let leftInner = null;
      let rightInner = null;
      let prev = solid(150, y);
      for (let x = 151; x < 380; x += 1) {
        const now = solid(x, y);
        if (prev && !now && leftInner === null) leftInner = x - 1;
        if (!prev && now && leftInner !== null && rightInner === null) rightInner = x;
        prev = now;
      }
      if (leftInner !== null && rightInner !== null) edges.push({ y, leftInner, rightInner });
    }

    // The silhouette edge is stepped at this resolution, so a constant offset of it comes out
    // ragged. Fit a quadratic to the edge and offset the fitted line instead.
    const fitQuadratic = (points) => {
      let s0 = 0; let s1 = 0; let s2 = 0; let s3 = 0; let s4 = 0;
      let t0 = 0; let t1 = 0; let t2 = 0;
      for (const [y, x] of points) {
        s0 += 1; s1 += y; s2 += y * y; s3 += y ** 3; s4 += y ** 4;
        t0 += x; t1 += y * x; t2 += y * y * x;
      }
      // Solve the 3x3 normal equations by Cramer's rule.
      const m = [
        [s4, s3, s2, t2],
        [s3, s2, s1, t1],
        [s2, s1, s0, t0],
      ];
      const det3 = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
        - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
        + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
      const base = det3(m);
      const solve = (col) => {
        const copy = m.map((row) => [...row]);
        for (let r = 0; r < 3; r += 1) copy[r][col] = m[r][3];
        return det3(copy) / base;
      };
      return { a: solve(0), b: solve(1), c: solve(2) };
    };

    const width = 8;
    const yTop = edges[0].y;
    const yBottom = edges[edges.length - 1].y;
    const leftFit = fitQuadratic(edges.map((e) => [e.y, e.leftInner]));
    const rightFit = fitQuadratic(edges.map((e) => [e.y, e.rightInner]));
    const at = (fit, y) => fit.a * y * y + fit.b * y + fit.c;

    const band = (fit, direction) => {
      const inner = [];
      const outer = [];
      const steps = 7;
      for (let i = 0; i <= steps; i += 1) {
        const y = yTop + ((yBottom - yTop) * i) / steps;
        inner.push([at(fit, y), y]);
        outer.push([at(fit, y) + direction * width, y]);
      }
      // Slightly rounded ends, so the strip does not stop on a hard edge.
      const cap = direction * width * 0.5;
      return [
        ...inner,
        [at(fit, yBottom) + cap, yBottom + 2],
        ...outer.reverse(),
        [at(fit, yTop) + cap, yTop - 2],
      ];
    };

    out['back-adductors'] = {
      axis: AXIS.back,
      kept: 'silhouette inner thigh edge, both legs',
      rows: edges.length,
      fit: { left: leftFit, right: rightFit },
      d: `${toPath(band(leftFit, -1))} ${toPath(band(rightFit, 1))}`,
    };
  }
  return out;
}, originals);

console.log(JSON.stringify(built, null, 1));
fs.writeFileSync(outFile, JSON.stringify(built, null, 1));
await browser.close();
server.close();
