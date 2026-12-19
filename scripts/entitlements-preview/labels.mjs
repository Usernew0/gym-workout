/**
 * The six bot field labels the admin screen has to align, measured against their fields.
 * Usage: node scripts/entitlements-preview/labels.mjs pkg|member
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const mode = process.argv[2] || 'pkg';
const width = Number(process.argv[3] || 390);
const root = 'dist-preview';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5207, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width, height: 1400, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(() => { localStorage.setItem('love_app_lang', 'ar'); });
await page.goto('http://127.0.0.1:5207/scripts/entitlements-preview/index.html', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1100));
const click = async (n, i = 0) => {
  const ok = await page.evaluate((n, i) => {
    const els = [...document.querySelectorAll('button, a, [role="button"]')].filter((x) => !x.disabled);
    const hits = els.filter((x) => ((x.getAttribute('aria-label') || '') + ' ' + (x.textContent || '')).includes(n));
    if (!hits[i]) return false; hits[i].click(); return true;
  }, n, i);
  await new Promise((r) => setTimeout(r, 800));
  return ok;
};
await click(mode === 'pkg' ? 'تعديل' : 'استثناءات');
await new Promise((r) => setTimeout(r, 500));
const rows = await page.evaluate(() => {
  const wanted = ['الافتراضي / يوم', 'سقف كلي / يوم', 'PDF / يوم', 'Excel / يوم', 'التقدم / يوم', 'التمرين / يوم', 'تسجيل الشات / يوم', 'تفاصيل البوت', 'المناطق', 'لكل عضلة', 'فيديوهات'];
  const out = [];
  for (const s of document.querySelectorAll('span')) {
    const t = (s.textContent || '').replace(/\s+/g, ' ').trim();
    if (!wanted.includes(t)) continue;
    const field = s.parentElement.querySelector('input, select');
    if (!field) continue;
    const cs = getComputedStyle(s);
    const range = document.createRange();
    range.selectNodeContents(s);
    const tr = range.getBoundingClientRect();
    const ir = field.getBoundingClientRect();
    out.push({ label: t, testid: field.getAttribute('data-testid') || '', dir: cs.direction, bidi: cs.unicodeBidi, align: cs.textAlign, textRight: Math.round(tr.right), fieldRight: Math.round(ir.right), delta: Math.round(tr.right - ir.right) });
  }
  return out;
});
for (const r of rows) console.log(`${r.delta === 0 ? 'OK  ' : 'MISS'} ${r.label.padEnd(20)} ${r.testid.padEnd(26)} bidi=${r.bidi} align=${r.align} textRight=${r.textRight} fieldRight=${r.fieldRight} delta=${r.delta}`);
console.log(`${rows.length} labels, ${rows.filter((r) => r.delta !== 0).length} misaligned`);
await browser.close();
server.close();
