/**
 * Shoots the setup card and the focus panel at card size, in English and Arabic.
 *
 * Same method as the other preview harnesses: build with the app's own CSS pipeline, serve
 * the build, drive Chrome through puppeteer-core, screenshot the element rather than the
 * page so the shot is the card and nothing else.
 *
 * Usage: node scripts/focus-preview/shoot.mjs [outDir]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, 'dist');
const outDir = process.argv[2] || '/downloads/focus-preview-shots';
fs.mkdirSync(outDir, { recursive: true });

const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(root, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(5199, '127.0.0.1', resolve));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();

const SHOTS = ['setup', 'focus-new', 'focus-volume', 'layout'];
const URL_BASE = 'http://127.0.0.1:5199/scripts/focus-preview/index.html';

for (const lang of ['en', 'ar']) {
  await page.setViewport({ width: 1180, height: 1400, deviceScaleFactor: 2 });
  await page.goto(`${URL_BASE}#${lang}`, { waitUntil: 'networkidle0' });
  await page.evaluate((l) => localStorage.setItem('love_app_lang', l), lang);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((resolve) => setTimeout(resolve, 500));
  for (const id of SHOTS) {
    const element = await page.$(`[data-shot="${id}"]`);
    if (!element) { console.log('MISSING SHOT', id); continue; }
    const file = path.join(outDir, `${id}-${lang}.png`);
    await element.screenshot({ path: file });
    console.log('shot', file);
  }
  // What the panel actually says, so the shot can be checked against the logic.
  const readout = await page.evaluate(() => {
    const panel = document.querySelector('[data-shot="focus-volume"] [data-testid="focus-panel"]');
    if (!panel) return null;
    return {
      mode: panel.getAttribute('data-mode'),
      items: [...panel.querySelectorAll('li')].map((li) => li.getAttribute('data-testid') + ' :: ' + li.textContent),
    };
  });
  console.log(JSON.stringify({ lang, readout }, null, 2));
}

await browser.close();
server.close();
