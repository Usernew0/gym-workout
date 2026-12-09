import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = 'dist-preview';
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.woff2':'font/woff2', '.png':'image/png', '.svg':'image/svg+xml', '.json':'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(5201, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none','--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:5201/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
await page.evaluate(() => { localStorage.setItem('gym_theme_v1:instinct','current'); localStorage.setItem('love_app_lang','ar'); });
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 900));
const out = await page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 4;
  const ctx = cv.getContext('2d');
  const toHex = (val) => {
    if (!val) return null;
    const s = val.trim();
    if (s.startsWith('#')) return s.toLowerCase();
    ctx.clearRect(0,0,4,4); ctx.fillStyle = '#000'; ctx.fillStyle = s;
    const painted = ctx.fillStyle;
    ctx.clearRect(0,0,4,4); ctx.fillRect(0,0,4,4);
    const d = ctx.getImageData(0,0,1,1).data;
    return '#' + [d[0],d[1],d[2]].map(x => x.toString(16).padStart(2,'0')).join('') + (d[3] < 255 ? ` (a=${(d[3]/255).toFixed(2)})` : '');
  };
  const rs = getComputedStyle(document.documentElement);
  const names = ['--app-bg','--color-white','--color-black',
    '--color-neutral-100','--color-neutral-200','--color-neutral-300','--color-neutral-400','--color-neutral-500','--color-neutral-600','--color-neutral-700','--color-neutral-800','--color-neutral-900','--color-neutral-950',
    '--color-red-100','--color-red-200','--color-red-300','--color-red-400','--color-red-500','--color-red-600','--color-red-900','--color-red-950',
    '--color-sky-300','--color-sky-400','--color-sky-500','--color-sky-600',
    '--color-emerald-300','--color-emerald-400','--color-emerald-500','--color-emerald-600',
    '--color-amber-300','--color-amber-400','--color-amber-500',
    '--color-rose-300','--color-rose-400','--color-rose-500','--color-rose-600',
    '--radius-lg','--radius-xl','--radius-2xl','--radius-3xl','--font-sans','--font-serif','--font-num','--font-display'];
  const tokens = {};
  for (const n of names) { const v = rs.getPropertyValue(n).trim(); tokens[n] = v ? { raw: v, hex: toHex(v) } : null; }
  const pick = (el) => { if (!el) return null; const c = getComputedStyle(el); const r = el.getBoundingClientRect(); return { fontSize: c.fontSize, fontWeight: c.fontWeight, lineHeight: c.lineHeight, fontFamily: c.fontFamily, color: toHex(c.color), bg: toHex(c.backgroundColor), borderColor: toHex(c.borderTopColor), borderWidth: c.borderTopWidth, radius: c.borderTopLeftRadius, padding: c.padding, w: Math.round(r.width), h: Math.round(r.height) }; };
  const main = document.querySelector('main');
  const hero = main.querySelector('.gym-card');
  const h1 = main.querySelector('h1');
  const eyebrow = h1 && h1.previousElementSibling ? h1.previousElementSibling : null;
  const hint = h1 ? h1.nextElementSibling : null;
  const statCell = main.querySelector('.gym-num-md');
  const navLabel = document.querySelector('.gym-nav button span:last-child');
  const navBtn = document.querySelector('.gym-nav button');
  const inner = main.firstElementChild;
  return {
    tokens,
    elements: {
      heroCard: pick(hero),
      h1: pick(h1),
      eyebrow: pick(eyebrow),
      hint: pick(hint),
      statValue: pick(statCell),
      statLabel: statCell ? pick(statCell.previousElementSibling) : null,
      navButton: pick(navBtn),
      navLabel: pick(navLabel),
      mainInner: inner ? { padding: getComputedStyle(inner).padding, maxWidth: getComputedStyle(inner).maxWidth } : null,
    },
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close(); server.close();
