/**
 * Dev-only proof for the per-user background image.
 *
 * Runs on the theme-preview harness, which swaps the data services for stubs. The
 * syncService stub answers a member's adminSettings write with "Forbidden", exactly as
 * the deployed server does, and records account saves. This script drives the real
 * Profile screen through all three write paths (upload, dim slider, remove) and prints
 * what the screen said and which document each save went to.
 *
 * Usage: node scripts/theme-preview/bg-upload-proof.mjs <dist-preview dir> <screenshot path> [image path]
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] || 'dist-preview';
const shotPath = process.argv[3] || '/tmp/bg-upload-proof.png';
const imagePath = path.resolve(process.argv[4] || 'public/choose/images/1.jpg');
// "upload" stops after the first save (the state a member sees right after picking a file);
// "remove" runs upload, dim slider and remove, which is the default.
const stage = process.argv[5] || 'remove';

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5199, '127.0.0.1', r));

/** Runs in the page: what the screen says, and what reached the account document. */
function readState() {
  const banner = [...document.querySelectorAll('div')].find((d) => {
    const cls = String(d.className || '');
    return d.children.length <= 2 && (cls.includes('border-emerald-500/30') || cls.includes('border-rose-500/30'));
  });
  const saves = (globalThis.__accountSaves || []).map((s) => ({
    username: s.username,
    docId: s.id,
    background: s.websiteBackground
      ? {
          dataUrlPrefix: String(s.websiteBackground.imageUrl).slice(0, 22),
          dataUrlChars: String(s.websiteBackground.imageUrl).length,
          dimPercent: s.websiteBackground.dimPercent,
        }
      : null,
  }));
  const localBg = localStorage.getItem('gymworkout_bg_instinct');
  return {
    banner: banner ? banner.textContent.trim() : null,
    accountSaveCount: saves.length,
    lastAccountSave: saves[saves.length - 1] || null,
    localBackgroundStored: localBg ? JSON.parse(localBg).imageUrl.slice(0, 22) : null,
    previewImageShown: !!document.querySelector('[style*="background-image"]'),
  };
}

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});

const page = await browser.newPage();
await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5199/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  localStorage.setItem('gym_theme_v1:instinct', 'volt');
  localStorage.setItem('love_app_lang', 'en');
  localStorage.removeItem('gymworkout_bg_instinct');
});
await page.reload({ waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 700));

const tabClicked = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Profile');
  if (!b) return false;
  b.click();
  return true;
});
await new Promise((r) => setTimeout(r, 800));

const input = await page.$('input[type="file"]');
if (!input) {
  console.log(JSON.stringify({ error: 'file input not found', tabClicked }));
  await browser.close();
  server.close();
  process.exit(1);
}

// 1. Upload
await input.uploadFile(imagePath);
await new Promise((r) => setTimeout(r, 2500));
const upload = await page.evaluate(readState);

if (stage === 'upload') {
  await page.evaluate(() => {
    const leaf = [...document.querySelectorAll('main *')].find((x) => x.children.length === 0 && (x.textContent || '').includes('Background Dim'));
    if (leaf) leaf.scrollIntoView({ block: 'center' });
  });
  await new Promise((r) => setTimeout(r, 400));
  fs.mkdirSync(path.dirname(shotPath), { recursive: true });
  await page.screenshot({ path: shotPath });
  console.log(JSON.stringify({ tabClicked, upload, screenshot: shotPath }, null, 2));
  await browser.close();
  server.close();
  process.exit(0);
}

// 2. Dim slider (debounced write)
const dimMoved = await page.evaluate(() => {
  const range = document.querySelector('input[type="range"]');
  if (!range) return false;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(range, '50');
  range.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
});
await new Promise((r) => setTimeout(r, 1400));
const dimChange = await page.evaluate(readState);

// 3. Remove
const removeClicked = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('Remove Background'));
  if (!b) return false;
  b.click();
  return true;
});
await new Promise((r) => setTimeout(r, 1400));
const remove = await page.evaluate(readState);

await page.evaluate(() => {
  const leaf = [...document.querySelectorAll('main *')].find((x) => x.children.length === 0 && (x.textContent || '').includes('Background Dim'));
  if (leaf) leaf.scrollIntoView({ block: 'center' });
});
await new Promise((r) => setTimeout(r, 400));
fs.mkdirSync(path.dirname(shotPath), { recursive: true });
await page.screenshot({ path: shotPath });

console.log(JSON.stringify({ tabClicked, upload, dimMoved, dimChange, removeClicked, remove, screenshot: shotPath }, null, 2));

await browser.close();
server.close();
