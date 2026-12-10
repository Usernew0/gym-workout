/**
 * Proof for the member theme path.
 *
 * Renders the real member shell (GymApp) with the settings a member actually gets —
 * the member-readable `publicSettings/app` mirror, never the adminSettings document
 * that holds the admin's pick — and reports the theme the shell applied, plus what it
 * tried to save when a theme is picked.
 *
 * Usage: node scripts/theme-preview/member-theme-proof.mjs <distDir> <label>
 * Writes one PNG per scenario to /tmp/theme-proof/<label>-<scenario>.png and prints a
 * JSON summary.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] || 'dist-preview';
const label = process.argv[3] || 'run';
const outDir = '/tmp/theme-proof';
fs.mkdirSync(outDir, { recursive: true });

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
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

/** The mirror document production writes today: member-safe settings, no theme. */
const mirrorToday = {
  favicon: '',
  imageUrl: '',
  dimPercent: 72,
  autoLogoutEnabled: false,
  autoLogoutMinutes: 15,
  loginLockoutSeconds: 60,
  loginMaxAttempts: 5,
  telegramBotConfigured: true,
  telegramEnabled: true,
  telegramNotifyWater: true,
  updatedAt: new Date().toISOString(),
};

/** The same mirror once it carries the theme the admin picked in the panel. */
const mirrorWithDefault = (defaultTheme) => ({ ...mirrorToday, defaultTheme });

const account = (extra = {}) => ({
  id: 'user_instinct',
  username: 'instinct',
  displayName: 'instinct',
  role: 'member',
  gender: 'male',
  weightUnitPreference: 'kg',
  ...extra,
});

const scenarios = [
  {
    // A member with no saved theme, and the admin has picked Poster. This is the case
    // the question is about: what does a fresh member actually get?
    name: 'admin-default-poster',
    why: 'member mirror carries the admin default poster, member has no theme of their own',
    scenario: { accounts: [account()], settings: [{ id: 'app', ...mirrorWithDefault('poster') }] },
    clearLocal: true,
    expect: 'poster',
  },
  {
    // The member picked Calm on another device; the account document holds it.
    name: 'own-theme-calm',
    why: 'account document says calm, admin default is poster',
    scenario: {
      accounts: [account({ theme: 'calm' })],
      settings: [{ id: 'app', ...mirrorWithDefault('poster') }],
    },
    clearLocal: true,
    expect: 'calm',
  },
  {
    // This device already has a pick: it wins over both remote sources.
    name: 'device-theme-scoreboard',
    why: 'this device saved scoreboard, account says calm, admin default poster',
    scenario: {
      accounts: [account({ theme: 'calm' })],
      settings: [{ id: 'app', ...mirrorWithDefault('poster') }],
    },
    localTheme: 'scoreboard',
    expect: 'scoreboard',
  },
  {
    // The admin's pick, before the mirror carried it: what members get when the value
    // sits only in the adminSettings document a member cannot read.
    name: 'mirror-without-theme',
    why: 'mirror is the old shape (no defaultTheme) while the admin picked poster',
    scenario: { accounts: [account()], settings: [{ id: 'app', ...mirrorToday }] },
    clearLocal: true,
    expect: 'volt',
  },
  {
    // Picking a theme must reach the member's own account document, not adminSettings.
    name: 'pick-writes-account',
    why: 'member picks Poster in the picker',
    scenario: { accounts: [account()], settings: [{ id: 'app', ...mirrorWithDefault('volt') }] },
    clearLocal: true,
    pick: 'poster',
    expect: 'poster',
    expectSave: { theme: 'poster' },
    expectCopy: 'Saved to your account',
  },
  {
    // A pick that only ever lived on this device reaches the account on the next load.
    name: 'device-pick-backfills-account',
    why: 'this device saved scoreboard, the account has no theme yet',
    scenario: { accounts: [account()], settings: [{ id: 'app', ...mirrorWithDefault('poster') }] },
    localTheme: 'scoreboard',
    expect: 'scoreboard',
    expectSave: { theme: 'scoreboard' },
  },
  {
    // When the account write fails the copy must not claim it was saved there.
    name: 'pick-save-fails',
    why: 'member picks Poster but the account write is refused',
    scenario: { accounts: [account()], settings: [{ id: 'app', ...mirrorWithDefault('volt') }] },
    clearLocal: true,
    pick: 'poster',
    failAccountSave: true,
    expect: 'poster',
    expectCopy: 'this device only',
  },
];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});

const results = [];
for (const s of scenarios) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument((sc, fail) => {
    globalThis.__PREVIEW_SCENARIO = sc;
    globalThis.__accountSaves = [];
    globalThis.__failAccountSave = Boolean(fail);
  }, s.scenario, s.failAccountSave);
  await page.goto('http://127.0.0.1:5199/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
  await page.evaluate((localTheme) => {
    localStorage.clear();
    localStorage.setItem('love_app_lang', 'en');
    if (localTheme) localStorage.setItem(`gym_theme_v1:instinct`, localTheme);
  }, s.localTheme || '');
  await page.reload({ waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 900));

  // Open the Profile tab, where the theme picker lives.
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) =>
      ['Profile', 'الملف الشخصي'].includes((x.textContent || '').trim()),
    );
    if (b) b.click();
  });
  await new Promise((r) => setTimeout(r, 700));

  let pickClicked = false;
  if (s.pick) {
    pickClicked = await page.evaluate((id) => {
      const btn = [...document.querySelectorAll('button[role="radio"], button')].find((b) => {
        const label = (b.textContent || '').toLowerCase();
        const wanted = { poster: ['poster', 'بوستر'], volt: ['volt', 'فولت'] }[id] || [id];
        return wanted.some((w) => label.includes(w)) && b.closest('[role="radiogroup"]');
      });
      if (!btn) return false;
      btn.click();
      return true;
    }, s.pick);
    await new Promise((r) => setTimeout(r, 600));
  }

  const observed = await page.evaluate(() => ({
    dataTheme: document.documentElement.getAttribute('data-theme'),
    colorScheme: document.documentElement.style.colorScheme,
    copy: (document.querySelector('[data-theme-note]')?.textContent || '').replace(/\s+/g, ' ').trim(),
    accountSaves: (globalThis.__accountSaves || []).map((u) => ({
      id: u?.id,
      username: u?.username,
      theme: u?.theme,
    })),
  }));

  const shot = path.join(outDir, `${label}-${s.name}.png`);
  await page.screenshot({ path: shot });
  const checks = [observed.dataTheme === s.expect];
  if (s.expectSave) {
    checks.push(observed.accountSaves.some((save) => save.theme === s.expectSave.theme && save.id));
  }
  if (s.expectCopy) checks.push(observed.copy.includes(s.expectCopy));
  results.push({
    scenario: s.name,
    why: s.why,
    expected: s.expect,
    observed: observed.dataTheme,
    ok: checks.every(Boolean),
    colorScheme: observed.colorScheme,
    copy: observed.copy,
    pickClicked,
    accountSaves: observed.accountSaves,
    screenshot: shot,
  });
  await page.close();
}

await browser.close();
server.close();
console.log(JSON.stringify(results, null, 2));
const wrong = results.filter((r) => !r.ok);
if (wrong.length) {
  console.error(`\n${wrong.length} scenario(s) did not match: ${wrong.map((r) => `${r.scenario} (got ${r.observed}, expected ${r.expected})`).join(', ')}`);
  process.exit(1);
}
