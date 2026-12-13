/**
 * The composed build, saving a real session to the Firestore emulator, then reloading.
 *
 * Run with the emulator listening on 127.0.0.1:8091 and dist-free-live built with
 * VITE_FIRESTORE_EMULATOR=127.0.0.1:8091.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = 'dist-free-live';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5203, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});

const openCard = async (page) => {
  await page.evaluate((label) => {
    const tab = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === label);
    tab?.click();
  }, 'تماريني');
  await new Promise((r) => setTimeout(r, 900));
  await page.evaluate(() => {
    const open = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('سجّل تمرين بره الجدول'));
    open?.click();
  });
  await new Promise((r) => setTimeout(r, 900));
};

const page = await browser.newPage();
await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument((s) => { window.__PREVIEW_SCENARIO = s; }, { username: 'instinct' });
await page.evaluateOnNewDocument(() => localStorage.setItem('love_app_lang', 'ar'));
await page.goto('http://127.0.0.1:5203/scripts/theme-preview/index.html', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 1200));
await openCard(page);

// Name the exercise, add it, then fill the first set.
const nameInput = await page.$('input[type="text"]');
await nameInput.click();
await nameInput.type('flat bench', { delay: 20 });
await page.evaluate(() => {
  const add = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('ضيف تمرين'));
  add?.click();
});
await new Promise((r) => setTimeout(r, 700));

// One set row on the first exercise, then the two numeric fields it carries.
await page.evaluate(() => {
  const addSet = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'ضيف مجموعة');
  addSet?.click();
});
await new Promise((r) => setTimeout(r, 600));
const weight = (await page.$$('input[inputmode="decimal"]'))[0];
const reps = (await page.$$('input[inputmode="numeric"]'))[0];
console.log('weight field:', Boolean(weight), 'reps field:', Boolean(reps));
await weight.click();
await weight.type('80', { delay: 20 });
await reps.click();
await reps.type('8', { delay: 20 });
await new Promise((r) => setTimeout(r, 400));

const saved = await page.evaluate(() => {
  const save = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('احفظ التمرين') && !b.disabled);
  if (!save) return 'no-enabled-save';
  save.click();
  return 'clicked';
});
console.log('save button:', saved);
await new Promise((r) => setTimeout(r, 3500));

await page.screenshot({ path: '/tmp/shots/z1-saved.png', fullPage: false });
const textAfterSave = await page.evaluate(() => document.body.innerText.slice(0, 1200));
console.log('AFTER SAVE:', textAfterSave.replace(/\n+/g, ' | '));

// A fresh page load: the same browser profile, a new document. Anything on screen now came from
// the database, not from the previous render.
const page2 = await browser.newPage();
await page2.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2 });
await page2.evaluateOnNewDocument((s) => { window.__PREVIEW_SCENARIO = s; }, { username: 'instinct' });
await page2.evaluateOnNewDocument(() => localStorage.setItem('love_app_lang', 'ar'));
await page2.goto('http://127.0.0.1:5203/scripts/theme-preview/index.html', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 1500));
await openCard(page2);
await new Promise((r) => setTimeout(r, 1500));
await page2.screenshot({ path: '/tmp/shots/z2-after-reload.png', fullPage: false });
const textAfterReload = await page2.evaluate(() => document.body.innerText.slice(0, 1200));
console.log('AFTER RELOAD:', textAfterReload.replace(/\n+/g, ' | '));

await browser.close();
server.close();
