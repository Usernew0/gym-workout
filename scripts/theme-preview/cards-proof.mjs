/**
 * Proof for the «الكروت» (cards) appearance.
 *
 * Mounts the real member shell (GymApp) through the repo's theme-preview entry, which
 * swaps the data services for the preview stubs — so the member has his plan, its weeks
 * and its logged sets. Account theme cards, gym default volt.
 *
 * Usage: node scripts/theme-preview/cards-proof.mjs [distDir]
 * Writes PNGs to /downloads/cards-*.png and prints a JSON summary.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] || '/tmp/cron/dist-preview';
const outDir = '/downloads';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/json', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5211, '127.0.0.1', r));

const account = (extra = {}) => ({
  id: 'user_instinct', username: 'instinct', displayName: 'instinct', role: 'member',
  gender: 'male', weightUnitPreference: 'kg', ...extra,
});
const mirror = { favicon: '', imageUrl: '', dimPercent: 72, autoLogoutEnabled: false, autoLogoutMinutes: 15, loginLockoutSeconds: 60, loginMaxAttempts: 5, telegramBotConfigured: false, telegramEnabled: false, updatedAt: new Date().toISOString(), defaultTheme: 'volt' };

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.evaluateOnNewDocument((sc) => { globalThis.__PREVIEW_SCENARIO = sc; globalThis.__accountSaves = []; }, { accounts: [account({ theme: 'cards' })], settings: [{ id: 'app', ...mirror }] });
await page.goto('http://127.0.0.1:5211/scripts/theme-preview/index.html', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('love_app_lang', 'ar'); });
await page.reload({ waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 2600));

const log = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = async (cands, note) => {
  const hit = await page.evaluate((list) => {
    const b = [...document.querySelectorAll('button, a')].find((x) => list.some((c) => (x.textContent || '').replace(/\s+/g, ' ').trim().includes(c)));
    if (!b) return null;
    b.click();
    return (b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  }, cands);
  log.push({ note, clicked: hit });
  await pause(900);
  return hit;
};
const shot = async (name) => {
  // Every screen shot starts at the top of its own scroll container.
  await page.evaluate(() => {
    const m = document.querySelector('main');
    if (m) m.scrollTo({ top: 0, behavior: 'instant' });
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await new Promise((r) => setTimeout(r, 350));
  const p = path.join(outDir, `cards-${name}.png`);
  await page.screenshot({ path: p });
  return p;
};
const themeOf = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));

const themeNow = await themeOf();
const shots = [];
const facts = {};
let expandedLabels = [];

// 1 · الرئيسية
shots.push(await shot('dash'));

// 2 · التقدم — the period switch has to read as ink, not the base red
await clickText(['التقدم'], 'progress tab');
shots.push(await shot('prog'));
facts.period = await page.evaluate(() => {
  const sw = document.querySelector("[data-testid='progress-period-switch']");
  if (!sw) return null;
  const on = sw.querySelector("[aria-selected='true']");
  const off = sw.querySelector("[aria-selected='false']");
  const cs = (el) => el ? getComputedStyle(el) : null;
  return {
    on: on ? { bg: cs(on).backgroundColor, color: cs(on).color, text: (on.textContent || '').trim() } : null,
    off: off ? { bg: cs(off).backgroundColor, color: cs(off).color, text: (off.textContent || '').trim() } : null,
    rail: { bg: cs(sw).backgroundColor, radius: cs(sw).borderRadius },
  };
});

// 3 · تماريني — the plan and its logged sets
await clickText(['تماريني'], 'workouts tab');
await pause(700);
shots.push(await shot('work'));
facts.work = await page.evaluate(() => {
  const txt = document.body.innerText;
  return {
    planChips: [...document.querySelectorAll('.rd-chip')].map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 4),
    exerciseCards: document.querySelectorAll("[id^='exercise-card-']").length,
    setInputs: document.querySelectorAll("input[inputmode='decimal'], input[inputmode='numeric']").length,
    hasEmptyState: txt.includes('لا توجد خطط تمرين بعد'),
  };
});
// Open the first two exercises so their logged set rows are on screen — this is the
// screen he actually lives in, and it is the one the appearance has to survive.
expandedLabels = await page.evaluate(() => {
  const btns = [...document.querySelectorAll("[aria-label^='Expand']")].slice(0, 2);
  btns.forEach((b) => b.click());
  return btns.map((b) => b.getAttribute('aria-label'));
});
await pause(900);
await page.evaluate(() => {
  const card = document.querySelector("[id^='exercise-card-']");
  if (card) card.scrollIntoView({ block: 'start' });
});
await pause(700);
shots.push(await shot('work-sets'));
facts.sets = await page.evaluate(() => {
  const card = document.querySelector("[id^='exercise-card-']");
  const inputs = card ? [...card.querySelectorAll('input')] : [];
  const row = card ? card.querySelector('.rd-ex-body') : null;
  const bg = (el) => el ? getComputedStyle(el).backgroundColor : null;
  return {
    expanded: document.querySelectorAll("[aria-expanded='true']").length,
    inputs: inputs.map((i) => ({ v: i.value, w: Math.round(i.getBoundingClientRect().width), bg: bg(i) })),
    bodyText: row ? (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 220) : null,
  };
});

// 4 · الملف الشخصي — the sign-out control, then the picker with «الكروت» in frame
await clickText(['الملف الشخصي'], 'profile tab');
await pause(700);
facts.signOut = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('تسجيل الخروج'));
  if (!b) return null;
  b.scrollIntoView({ block: 'center' });
  const cs = getComputedStyle(b);
  return { bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, text: (b.textContent || '').trim() };
});
await pause(500);
shots.push(await shot('profile-signout'));

// Taller viewport so the whole Appearance card, including the «الكروت» row, is in frame.
await page.setViewport({ width: 390, height: 1180, deviceScaleFactor: 2 });
await pause(600);
const picker = await page.evaluate(() => {
  const group = document.querySelector('[role="radiogroup"]');
  const opts = group ? [...group.querySelectorAll('button')].map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()) : [];
  const card = group ? group.closest('.gym-card') || group.parentElement : null;
  if (card) card.scrollIntoView({ block: 'center' });
  const note = (document.querySelector('[data-theme-note]') || {}).textContent || '';
  const on = group ? group.querySelector("[aria-checked='true']") : null;
  const cardsRow = group ? [...group.querySelectorAll('button')].find((b) => /الكروت|Cards/.test(b.textContent || '')) : null;
  const rect = cardsRow ? cardsRow.getBoundingClientRect() : null;
  return {
    options: opts,
    count: opts.length,
    note: note.replace(/\s+/g, ' ').trim(),
    selected: on ? (on.textContent || '').replace(/\s+/g, ' ').trim() : null,
    cardsRow: rect ? { top: Math.round(rect.top), bottom: Math.round(rect.bottom), viewport: window.innerHeight, fullyInFrame: rect.top >= 0 && rect.bottom <= window.innerHeight } : null,
  };
});
await pause(700);
shots.push(await shot('picker'));
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });

// 5 · Pick the base look (فولت) — it must still be there and still render
const pickedVolt = await page.evaluate(() => {
  const group = document.querySelector('[role="radiogroup"]');
  const b = group && [...group.querySelectorAll('button')].find((x) => /فولت|Volt/.test(x.textContent || ''));
  if (!b) return false; b.click(); return true;
});
await pause(1100);
const themeAfterVolt = await themeOf();
await clickText(['الرئيسية'], 'home tab (base)');
shots.push(await shot('dash-base-volt'));

// 6 · Back to «الكروت»
await clickText(['الملف الشخصي'], 'profile tab');
const pickedCards = await page.evaluate(() => {
  const group = document.querySelector('[role="radiogroup"]');
  const b = group && [...group.querySelectorAll('button')].find((x) => /الكروت|Cards/.test(x.textContent || ''));
  if (!b) return false; b.click(); return true;
});
await pause(1100);
const themeAfterCards = await themeOf();
await clickText(['الرئيسية'], 'home tab (cards again)');
shots.push(await shot('dash-again'));

// 7 · The dock's active item: accent fill, white content
facts.dock = await page.evaluate(() => {
  const on = document.querySelector('.th-nav-cards-item.is-on');
  const off = document.querySelector('.th-nav-cards-item:not(.is-on)');
  const cs = (el) => el ? getComputedStyle(el) : null;
  return {
    items: document.querySelectorAll('.th-nav-cards-item').length,
    on: on ? { label: (on.textContent || '').trim(), bg: cs(on).backgroundColor, color: cs(on).color, radius: cs(on).borderRadius } : null,
    off: off ? { label: (off.textContent || '').trim(), bg: cs(off).backgroundColor, color: cs(off).color } : null,
    underline: document.querySelectorAll('.gym-nav .bg-red-500.absolute').length,
  };
});

console.log(JSON.stringify({ themeNow, themeAfterVolt, themeAfterCards, pickedVolt, pickedCards, expandedLabels, facts, picker, log, shots }, null, 1));
await browser.close();
server.close();
