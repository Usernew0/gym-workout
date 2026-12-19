/**
 * The admin's member list with a search that matches nothing, so the empty state is on
 * screen rather than described.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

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
await new Promise((r) => server.listen(5214, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 1500, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(() => { localStorage.setItem('love_app_lang', 'ar'); });
await page.goto('http://127.0.0.1:5214/scripts/entitlements-preview/index.html', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('استثناءات'));
  b?.click();
});
await new Promise((r) => setTimeout(r, 700));
const typed = await page.evaluate(() => {
  const input = [...document.querySelectorAll('input')].find((i) => (i.getAttribute('placeholder') || '').includes('بحث'));
  if (!input) return false;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'zzz');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
});
await new Promise((r) => setTimeout(r, 800));
const y = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#root *')].find((e) => e.children.length === 0 && (e.textContent || '').includes('مفيش عضو'));
  if (!el) return null;
  const r = el.getBoundingClientRect();
  window.scrollTo({ top: r.top + window.scrollY - 220, behavior: 'instant' });
  return Math.round(r.top + window.scrollY);
});
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: '/tmp/shots/empty-member-search.png' });
console.log('typed', typed, 'y', y);
await browser.close();
server.close();
