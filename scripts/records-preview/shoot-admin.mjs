/**
 * Screenshot the admin shell (sidebar + one section per page) and the package editor in its
 * dialog, in both languages, from the built harness.
 *
 * Usage, after `npx vite build --config scripts/records-preview/vite.config.mjs`:
 *   node scripts/records-preview/shoot-admin.mjs /tmp/shots
 *
 * The panel draws a fixed header and a fixed sidebar, so these shoot the viewport, not a card.
 * Every other harness card is removed first: the proof should show the panel, not the harness.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const outDir = process.argv[2] || '/tmp/shots';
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
await new Promise((r) => server.listen(5238, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 860, deviceScaleFactor: 1.5 });

const open = async (lang) => {
  await page.goto('http://127.0.0.1:5238/scripts/records-preview/index.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.evaluate((v) => localStorage.setItem('love_app_lang', v), lang);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForSelector('section', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 900));
};

// Keep only the card whose caption contains the needle, and drop the harness page chrome.
const isolate = async (needle) => {
  await page.evaluate((n) => {
    const cards = [...document.querySelectorAll('section')];
    const keep = cards.find((s) => (s.querySelector('p')?.textContent || '').includes(n));
    cards.forEach((s) => { if (s !== keep) s.remove(); });
    if (keep) { keep.style.margin = '0'; keep.style.padding = '0'; }
    window.scrollTo(0, 0);
  }, needle);
  await new Promise((r) => setTimeout(r, 300));
};

// The panel reports fixture gaps as toasts ("could not load ..."). They say nothing about the
// change being photographed, so they are cleared before each shot.
const clearToasts = async () => {
  await page.evaluate(() => document.querySelectorAll('[role="alert"]').forEach((el) => el.remove()));
  await new Promise((r) => setTimeout(r, 200));
};

for (const lang of ['en', 'ar']) {
  // 1. the shell: header, sidebar, one section on screen
  await open(lang);
  await isolate('Admin panel · the section sidebar');
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-shell-${lang}.png` });
  console.log(`${lang}: admin-shell-${lang}.png`);

  // 2. a section the sidebar switched to, so the shot shows the paging, not just the first page
  await page.evaluate(() => {
    document.querySelector('[data-testid="admin-nav-packages_section"]')?.click();
  });
  await new Promise((r) => setTimeout(r, 500));
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-shell-packages-${lang}.png` });
  console.log(`${lang}: admin-shell-packages-${lang}.png`);

  // 3. the create-user form as a dialog (the section list stays behind it)
  await open(lang);
  await isolate('Admin panel · the section sidebar');
  await page.evaluate(() => document.querySelector('[data-testid="open-user-form"]')?.click());
  await new Promise((r) => setTimeout(r, 500));
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-user-dialog-${lang}.png` });
  console.log(`${lang}: admin-user-dialog-${lang}.png`);

  // 4. the SEO form as a dialog
  await open(lang);
  await isolate('Admin panel · the section sidebar');
  await page.evaluate(() => document.querySelector('[data-testid="admin-nav-seo_section"]')?.click());
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => document.querySelector('[data-testid="open-seo-form"]')?.click());
  await new Promise((r) => setTimeout(r, 500));
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-seo-dialog-${lang}.png` });
  console.log(`${lang}: admin-seo-dialog-${lang}.png`);

  // 5. the Telegram bot settings as a dialog
  await open(lang);
  await isolate('Admin panel · the section sidebar');
  await page.evaluate(() => document.querySelector('[data-testid="admin-nav-telegram_alerts_section"]')?.click());
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => document.querySelector('[data-testid="tg-tab-settings"]')?.click());
  await new Promise((r) => setTimeout(r, 400));
  await page.evaluate(() => document.querySelector('[data-testid="open-telegram-settings"]')?.click());
  await new Promise((r) => setTimeout(r, 500));
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-telegram-dialog-${lang}.png` });
  console.log(`${lang}: admin-telegram-dialog-${lang}.png`);

  // 5b. the packages section itself, whole page
  await open(lang);
  await isolate('Packages and entitlements · the reworked section');
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-packages-section-${lang}.png`, fullPage: true });
  console.log(`${lang}: admin-packages-section-${lang}.png`);

  // 6. one section at a time: the maintenance card belongs only to Database Diagnostics
  for (const [section, name] of [
    ['users_section', 'users'],
    ['seo_section', 'seo'],
    ['db_diagnostics_section', 'diagnostics'],
  ]) {
    await open(lang);
    await isolate('Admin panel · the section sidebar');
    await page.evaluate((id) => document.querySelector(`[data-testid="admin-nav-${id}"]`)?.click(), section);
    await new Promise((r) => setTimeout(r, 700));
    // the harness box clips the panel at 620px; open it so the whole section page is photographed
    await page.evaluate(() => {
      document.querySelectorAll('div').forEach((el) => {
        if ((el.getAttribute('class') || '').includes('h-[620px]')) {
          el.style.height = 'auto';
          el.style.overflow = 'visible';
        }
      });
    });
    await new Promise((r) => setTimeout(r, 300));
    await clearToasts();
    await page.screenshot({ path: `${outDir}/admin-${name}-page-${lang}.png`, fullPage: true });
    console.log(`${lang}: admin-${name}-page-${lang}.png`);
  }

  // 7. the package editor as a dialog
  await open(lang);
  await isolate('Packages and entitlements · the package editor in a dialog');
  const clicked = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid^="edit-package-"]');
    if (!btn) return false;
    btn.click();
    return true;
  });
  await new Promise((r) => setTimeout(r, 600));
  console.log(`${lang}: dialog opened = ${clicked}`);
  await clearToasts();
  await page.screenshot({ path: `${outDir}/admin-package-dialog-${lang}.png` });
  console.log(`${lang}: admin-package-dialog-${lang}.png`);
}

await browser.close();
server.close();
