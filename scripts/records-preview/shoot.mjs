/**
 * Screenshot one card from the preview harness, in both languages.
 *
 * Usage, after a build:
 *   node scripts/records-preview/shoot.mjs "The final pair" /tmp/final-pair
 *
 * Writes <prefix>-en.png and <prefix>-ar.png at 390 wide, 2x, which is the width the app is
 * reviewed at. The section is found by the card's title text, so a title that changes here has to
 * change in this argument too.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const [titleNeedle, outPrefix] = process.argv.slice(2);
if (!titleNeedle || !outPrefix) {
  console.error('usage: node scripts/records-preview/shoot.mjs "<card title>" <output prefix>');
  process.exit(1);
}

const root = path.resolve('scripts/records-preview/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(root, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(5237, '127.0.0.1', resolve));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 2 });

for (const lang of ['en', 'ar']) {
  await page.goto('http://127.0.0.1:5237/scripts/records-preview/index.html' + (process.env.HARNESS_QUERY || ''), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('section', { timeout: 60000 });
  // The harness reads the language from the same key the app uses.
  await page.evaluate((value) => localStorage.setItem('love_app_lang', value), lang);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('section', { timeout: 60000 });
  await new Promise((resolve) => setTimeout(resolve, 700));

  const handle = await page.evaluateHandle((needle) => (
    [...document.querySelectorAll('section')].find((el) => (el.querySelector('p')?.textContent || '').includes(needle)) || null
  ), titleNeedle);
  const section = handle.asElement();
  if (!section) { console.log(`${lang}: no section titled "${titleNeedle}"`); continue; }
  const file = `${outPrefix}-${lang}.png`;
  await section.screenshot({ path: file });
  console.log(`${lang}: ${file}`);
}

await browser.close();
server.close();
