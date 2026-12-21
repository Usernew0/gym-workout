/**
 * The member password cell, as it is now.
 *
 * Usage, after `npx vite build --config scripts/records-preview/vite.config.mjs`:
 *   node scripts/records-preview/shoot-password-cell.mjs /tmp/shots-pw
 *
 * It shoots the admin panel's User accounts section at desktop and at 390, and prints what
 * the cell says for each member plus whether any reveal control is left.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const outDir = process.argv[2] || '/tmp/shots-pw';
fs.mkdirSync(outDir, { recursive: true });

const root = path.resolve('scripts/records-preview/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(5243, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--font-render-hinting=none'],
});
const page = await browser.newPage();

const open = async (width, height, mobile) => {
  await page.setViewport({ width, height, deviceScaleFactor: 1.5, isMobile: mobile, hasTouch: mobile });
  await page.goto('http://127.0.0.1:5243/scripts/records-preview/index.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForSelector('[data-testid="admin-nav-users_section"]', { timeout: 20000 });
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('section')];
    const keep = cards.find((s) => (s.querySelector('p')?.textContent || '').includes('Admin panel · the section sidebar'));
    cards.forEach((s) => { if (s !== keep) s.remove(); });
    document.querySelectorAll('[role="alert"]').forEach((el) => el.remove());
  });
  await new Promise((r) => setTimeout(r, 800));
};

const report = () => page.evaluate(() => {
  const cells = [...document.querySelectorAll('[data-testid^="reset-password-"]')];
  const dots = (document.body.innerText.match(/••••••••/g) || []).length;
  return {
    resetControls: cells.length,
    eightDotMasks: dots,
    passwordLines: (document.body.innerText.match(/Password:\s*\S+/g) || []).slice(0, 4),
  };
});

await open(1280, 900, false);
console.log('desktop', JSON.stringify(await report()));
await page.screenshot({ path: `${outDir}/password-cell-desktop.png` });

await open(390, 844, true);
console.log('phone', JSON.stringify(await report()));
await page.screenshot({ path: `${outDir}/password-cell-390.png` });

await browser.close();
server.close();
console.log(`shots in ${outDir}`);
