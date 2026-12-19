/** Where a text string sits on the preview page, in CSS px, for cropping a 2x shot. */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const needles = process.argv.slice(2);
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
await new Promise((r) => server.listen(5212, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 1400, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument((sc) => {
  globalThis.__PREVIEW_SCENARIO = sc;
  localStorage.setItem('love_app_lang', 'ar');
  localStorage.setItem('gym_theme_v1:instinct', 'volt');
}, JSON.parse(process.env.SCENARIO || '{}'));
await page.goto('http://127.0.0.1:5212/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1500));
const tab = process.env.TAB;
if (tab) {
  await page.evaluate((t) => {
    const b = [...document.querySelectorAll('button, a')].find((x) => (x.textContent || '').includes(t));
    b?.click();
  }, tab);
  await new Promise((r) => setTimeout(r, 1200));
}
const clickText = process.env.CLICK;
if (clickText) {
  await page.evaluate((needle) => {
    const el = [...document.querySelectorAll('button, a')].find((x) => (x.textContent || '').includes(needle));
    el?.click();
  }, clickText);
  await new Promise((r) => setTimeout(r, 1200));
}
const out = await page.evaluate((list) => {
  const res = [];
  for (const needle of list) {
    const els = [...document.querySelectorAll('#root *')].filter((e) => e.children.length === 0 && (e.textContent || '').includes(needle));
    res.push({ needle, hits: els.slice(0, 3).map((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top + window.scrollY), bottom: Math.round(r.bottom + window.scrollY), text: (e.textContent || '').slice(0, 40) }; }) });
  }
  return res;
}, needles);
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
