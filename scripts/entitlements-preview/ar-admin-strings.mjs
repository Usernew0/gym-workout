/**
 * Latin text still showing on the admin screens while the app is in Arabic.
 * Prints the strings a member of the admin would read in English inside an Arabic screen.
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
await new Promise((r) => server.listen(5213, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 1400, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument(() => { localStorage.setItem('love_app_lang', 'ar'); });
await page.goto('http://127.0.0.1:5213/scripts/entitlements-preview/index.html', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1200));
const out = await page.evaluate(() => {
  const latin = /[A-Za-z]/;
  const skip = /^[\s\d.,:·/()%+\-–—×=]*$/;
  const found = [];
  for (const el of document.querySelectorAll('#root *')) {
    if (el.children.length) continue;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || skip.test(text) || !latin.test(text)) continue;
    // A string that is only Latin words and punctuation: no Arabic next to it.
    if (!/[\u0600-\u06FF]/.test(text)) found.push(text.slice(0, 60));
  }
  return Array.from(new Set(found));
});
console.log(`${out.length} Latin-only strings`);
for (const s of out) console.log('  ' + s);
await browser.close();
server.close();
