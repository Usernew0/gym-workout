// Verifies: a fresh member lands on the admin default, and a picked theme
// survives a reload. Run after building with vite.theme-preview.config.ts.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = 'dist-preview';
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.woff2':'font/woff2', '.png':'image/png', '.json':'application/json' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5199, '127.0.0.1', r));

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
const url = 'http://127.0.0.1:5199/scripts/theme-preview/index.html';

await page.goto(url, { waitUntil: 'networkidle0' });
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('love_app_lang', 'ar'); });
await page.reload({ waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 500));
const fresh = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));

// Pick Calm from the profile picker, the way a member would.
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'الملف الشخصي');
  b?.click();
});
await new Promise((r) => setTimeout(r, 600));
const clicked = await page.evaluate(() => {
  const radio = [...document.querySelectorAll('[role="radio"]')].find((x) => (x.textContent || '').includes('هدوء'));
  if (!radio) return false;
  radio.click();
  return true;
});
await new Promise((r) => setTimeout(r, 400));
const afterClick = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
await page.reload({ waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 600));
const afterReload = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));

console.log(JSON.stringify({ freshMemberTheme: fresh, pickerFound: clicked, afterClick, afterReload }, null, 1));
await browser.close();
server.close();
