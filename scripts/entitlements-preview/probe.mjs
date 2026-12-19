/**
 * Measures every field label on the admin packages screen against its own field:
 * painted text right edge vs the field's right edge, plus the computed bidi rules.
 *
 * Usage: node scripts/entitlements-preview/probe.mjs pkg|member
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2] || 'pkg';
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
await new Promise((r) => server.listen(5202, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 2000, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(() => { localStorage.setItem('love_app_lang', 'ar'); });
await page.goto('http://127.0.0.1:5202/scripts/entitlements-preview/index.html', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1100));

const click = async (needle, nth = 0) => {
  const ok = await page.evaluate((n, i) => {
    const els = [...document.querySelectorAll('button, a, [role="button"]')].filter((x) => !x.disabled);
    const hits = els.filter((x) => ((x.getAttribute('aria-label') || '') + ' ' + (x.textContent || '')).includes(n));
    if (!hits[i]) return false;
    hits[i].click();
    return true;
  }, needle, nth);
  await new Promise((r) => setTimeout(r, 800));
  return ok;
};

console.log(mode === 'pkg' ? 'edit ' + (await click('تعديل', 0)) : 'exceptions ' + (await click('استثناءات', 0)));
await new Promise((r) => setTimeout(r, 500));

const rows = await page.evaluate(() => {
  const out = [];
  for (const field of document.querySelectorAll('input, select')) {
    const label = field.closest('label');
    if (!label) continue;
    const r = label.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // the label's own text element: the first descendant that paints the caption
    const cap = [...label.querySelectorAll('span, div')].find((s) => {
      const t = (s.textContent || '').trim();
      return t && !s.querySelector('input, select') && s.children.length === 0;
    }) || label;
    const cs = getComputedStyle(cap);
    const range = document.createRange();
    range.selectNodeContents(cap);
    const tr = range.getBoundingClientRect();
    const ir = field.getBoundingClientRect();
    out.push({
      label: (cap.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 34),
      testid: field.getAttribute('data-testid') || field.type || '',
      dirAttr: cap.getAttribute && cap.getAttribute('dir'),
      dir: cs.direction,
      bidi: cs.unicodeBidi,
      align: cs.textAlign,
      rightEdgeDelta: Math.round(tr.right - ir.right),
      leftEdgeDelta: Math.round(tr.left - ir.left),
    });
  }
  return out;
});
const bad = rows.filter((r) => Math.abs(r.rightEdgeDelta) > 1);
console.log(`fields ${rows.length} | right-edge mismatches ${bad.length}`);
console.log(JSON.stringify(bad.length ? bad : rows.map((r) => ({ label: r.label, testid: r.testid, bidi: r.bidi, rightEdgeDelta: r.rightEdgeDelta })), null, 0));
await browser.close();
server.close();
