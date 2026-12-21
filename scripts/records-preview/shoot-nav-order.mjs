/**
 * Proof for the admin panel's section order, driven by a real mouse and a real finger in a
 * real browser, at both widths the panel is used at.
 *
 * Usage, after `npx vite build --config scripts/records-preview/vite.config.mjs`:
 *   node scripts/records-preview/shoot-nav-order.mjs /tmp/shots-nav
 *
 * Desktop column (1180): drag two sections, reload, restore, then move one with the keyboard.
 * Phone drawer (390): a finger drag on the grip reorders, a finger drag on the row body does
 * not (that is the scroll gesture), a tap still opens a section, the order survives a reload,
 * and restore puts the original order back.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const outDir = process.argv[2] || '/tmp/shots-nav';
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
await new Promise((r) => server.listen(5239, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const DEFAULT = [
  'workout_plans_section', 'users_section', 'activity_logs_section', 'security_threats_section',
  'security_favicon_section', 'exercise_mapping_section', 'catalogue_section', 'packages_section',
  'telegram_alerts_section', 'credentials_section', 'db_diagnostics_section', 'test_report_section',
  'seo_section', 'db_copy_section',
];

const results = {};
const say = (label, value) => { results[label] = value; console.log(`${label}: ${JSON.stringify(value)}`); };

const open = async () => {
  await page.goto('http://127.0.0.1:5239/scripts/records-preview/index.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.evaluate(() => localStorage.setItem('love_app_lang', 'en'));
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForSelector('[data-nav-section-id]', { timeout: 20000 });
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('section')];
    const keep = cards.find((s) => (s.querySelector('p')?.textContent || '').includes('Admin panel · the section sidebar'));
    cards.forEach((s) => { if (s !== keep) s.remove(); });
  });
  await wait(700);
};

const orderIn = (surface) => page.evaluate((s) => {
  const rows = document.querySelectorAll(`[data-nav-surface="${s}"] [data-nav-section-id]`);
  return [...rows].map((el) => el.getAttribute('data-nav-section-id'));
}, surface);

const rowBox = async (surface, id) => {
  const handle = await page.$(`[data-nav-surface="${surface}"] [data-nav-section-id="${id}"]`);
  if (!handle) throw new Error(`no ${surface} row for ${id}`);
  return handle.boundingBox();
};

const gripBox = async (surface, id) => {
  const handle = await page.$(`[data-nav-surface="${surface}"] [data-nav-section-id="${id}"] [data-nav-grip]`);
  if (!handle) throw new Error(`no ${surface} grip for ${id}`);
  return handle.boundingBox();
};

/** A real mouse drag: press on one row, travel over the other in steps, release. */
const dragWithMouse = async (fromId, toId) => {
  const from = await rowBox('column', fromId);
  const to = await rowBox('column', toId);
  const startX = from.x + 60;
  const startY = from.y + from.height / 2;
  const endX = to.x + 60;
  const endY = to.y + to.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= 14; i += 1) {
    await page.mouse.move(startX + ((endX - startX) * i) / 14, startY + ((endY - startY) * i) / 14);
    await wait(18);
  }
  await page.mouse.up();
  await wait(350);
};

/** A real finger drag: touch down on the grip, travel in steps, lift. */
const dragWithFinger = async (fromId, toId, { grip = true } = {}) => {
  const from = grip ? await gripBox('drawer', fromId) : await rowBox('drawer', fromId);
  const to = grip ? await gripBox('drawer', toId) : await rowBox('drawer', toId);
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  const endX = to.x + to.width / 2;
  const endY = to.y + to.height / 2;
  await page.touchscreen.touchStart(startX, startY);
  for (let i = 1; i <= 14; i += 1) {
    await page.touchscreen.touchMove(startX + ((endX - startX) * i) / 14, startY + ((endY - startY) * i) / 14);
    await wait(20);
  }
  await page.touchscreen.touchEnd();
  await wait(400);
};

const drawerTop = () => page.evaluate(() => {
  const el = document.querySelector('[data-nav-surface="drawer"]');
  if (el) el.scrollTop = 0;
});

const openDrawer = async () => {
  await page.evaluate(() => document.querySelector('[data-testid="open-section-drawer"]')?.click());
  await page.waitForSelector('[data-nav-surface="drawer"]', { timeout: 10000 });
  await wait(500);
};

// ---------------- desktop column ----------------
await page.setViewport({ width: 1180, height: 900, deviceScaleFactor: 1.5 });
await open();
say('desktop 1 default order', await orderIn('column'));
say('desktop 1 restore control is on screen', await page.evaluate(() => {
  const el = document.querySelector('[data-testid="admin-nav-restore-order"]');
  if (!el) return false;
  const box = el.getBoundingClientRect();
  return box.width > 40 && box.height > 10 && box.top > 0 && box.bottom < window.innerHeight;
}));
await page.screenshot({ path: `${outDir}/1-desktop-default-order.png` });

await dragWithMouse('packages_section', 'users_section');
await dragWithMouse('db_copy_section', 'security_favicon_section');
const afterDrags = await orderIn('column');
say('desktop 2 after two drags', afterDrags);
say('desktop 2 fourteen sections, none added or lost', afterDrags.length === DEFAULT.length && new Set(afterDrags).size === DEFAULT.length && DEFAULT.every((id) => afterDrags.includes(id)));
await page.screenshot({ path: `${outDir}/2-desktop-after-two-drags.png` });

await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
await page.waitForSelector('[data-nav-section-id]', { timeout: 20000 });
await wait(700);
const afterReload = await orderIn('column');
say('desktop 3 after reload', afterReload);
say('desktop 3 order held across the reload', JSON.stringify(afterReload) === JSON.stringify(afterDrags));
await page.screenshot({ path: `${outDir}/3-desktop-after-reload.png` });

await page.evaluate(() => document.querySelector('[data-testid="admin-nav-restore-order"]')?.click());
await wait(400);
say('desktop 4 after restore', await orderIn('column'));
say('desktop 4 the original order is back', JSON.stringify(await orderIn('column')) === JSON.stringify(DEFAULT));
await page.screenshot({ path: `${outDir}/4-desktop-after-restore.png` });

await page.evaluate(() => document.querySelector('[data-testid="admin-nav-handle-workout_plans_section"]')?.focus());
await page.keyboard.press('ArrowDown');
await wait(200);
await page.keyboard.press('ArrowDown');
await wait(300);
const afterKeyboard = await orderIn('column');
say('desktop 5 after two ArrowDown presses', afterKeyboard);
say('desktop 5 the focused section moved two places down', afterKeyboard[2] === 'workout_plans_section');
say('desktop 5 the move was announced', await page.evaluate(() => document.querySelector('[data-testid="admin-nav-announce"]')?.textContent?.trim() || ''));
await page.screenshot({ path: `${outDir}/5-desktop-keyboard-move.png` });
await page.evaluate(() => document.querySelector('[data-testid="admin-nav-restore-order"]')?.click());
await wait(300);

// ---------------- phone drawer, with a finger ----------------
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await open();
await openDrawer();
say('phone 6 drawer order', await orderIn('drawer'));
say('phone 6 the drawer lists every section', (await orderIn('drawer')).length === DEFAULT.length);
await drawerTop();
await page.screenshot({ path: `${outDir}/6-phone-drawer-default.png` });

// a finger on the row body is a scroll gesture: it must not reorder anything
const beforeBodyDrag = await orderIn('drawer');
await dragWithFinger('packages_section', 'users_section', { grip: false });
say('phone 7 a body drag did not reorder', JSON.stringify(await orderIn('drawer')) === JSON.stringify(beforeBodyDrag));
await page.screenshot({ path: `${outDir}/7-phone-body-drag-does-nothing.png` });

// a finger on the grip does reorder
await dragWithFinger('packages_section', 'users_section');
const afterFinger = await orderIn('drawer');
say('phone 8 after a finger drag on the grip', afterFinger);
say('phone 8 the dragged section moved up', afterFinger.indexOf('packages_section') < DEFAULT.indexOf('packages_section'));
await drawerTop();
await page.screenshot({ path: `${outDir}/8-phone-after-finger-drag.png` });

// a tap still opens a section, and the drawer closes behind it
await page.evaluate(() => document.querySelector('[data-testid="mobile-nav-seo_section"]')?.click());
await wait(600);
say('phone 9 a tap opened the section', await page.evaluate(() => window.location.hash.replace('#', '')));
say('phone 9 the drawer closed behind it', await page.evaluate(() => !document.querySelector('[data-nav-surface="drawer"]')));
await page.screenshot({ path: `${outDir}/9-phone-tap-opened-section.png` });

// the finger's order survives a reload
await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
await page.waitForSelector('[data-nav-section-id]', { timeout: 20000 });
await wait(700);
await openDrawer();
const phoneReload = await orderIn('drawer');
say('phone 10 after reload', phoneReload);
say('phone 10 the finger order held across the reload', JSON.stringify(phoneReload) === JSON.stringify(afterFinger));
await drawerTop();
await page.screenshot({ path: `${outDir}/10-phone-after-reload.png` });

// restore, in the drawer
await page.evaluate(() => document.querySelector('[data-testid="mobile-nav-restore-order"]')?.click());
await wait(400);
say('phone 11 after restore', await orderIn('drawer'));
say('phone 11 the original order is back', JSON.stringify(await orderIn('drawer')) === JSON.stringify(DEFAULT));
say('phone 11 the saved order is forgotten', (await page.evaluate(() => localStorage.getItem('gymworkout_admin_nav_order_admin'))) === null);
await drawerTop();
await page.screenshot({ path: `${outDir}/11-phone-after-restore.png` });

await browser.close();
server.close();
console.log(`shots in ${outDir}`);
