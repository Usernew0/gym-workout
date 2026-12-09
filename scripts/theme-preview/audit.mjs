/**
 * Responsive audit for the five member themes.
 *
 * Loads each member screen once per language, then for every theme and every
 * viewport width measures the layout: does the document scroll sideways, does
 * any element leave the viewport, does any element leave the card it lives in,
 * is any label clipped by its own box.
 *
 *   node scripts/theme-preview/audit.mjs ar,en
 *
 * Prints one line per (lang, screen, theme, width) and writes /tmp/audit.json.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = 'dist-preview';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5201, '127.0.0.1', r));

const LANGS = (process.argv[2] || 'ar,en').split(',');
const THEMES = ['current', 'volt', 'calm', 'scoreboard', 'poster'];
const WIDTHS = [320, 360, 390, 430, 768, 1024, 1440];
const HEIGHTS = { 320: 640, 360: 740, 390: 844, 430: 932, 768: 1024, 1024: 768, 1440: 900 };
const TABS = { dashboard: ['الرئيسية', 'Dashboard'], workouts: ['تماريني', 'My Workouts'], upload: ['رفع شيت', 'Upload Sheet'], profile: ['الملف الشخصي', 'Profile'] };
const SCREENS = [
  { name: 'dashboard', tab: 'dashboard' },
  { name: 'workout', tab: 'workouts', expandRow: 'Cable Crunches' },
  { name: 'upload', tab: 'upload' },
  { name: 'profile', tab: 'profile' },
];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
const results = [];

function measure() {
  const vw = window.innerWidth;
  const main = document.querySelector('main') || document.documentElement;
  const doc = document.documentElement;
  const problems = [];
  const push = (o) => { if (problems.length < 12) problems.push(o); else problems.more = (problems.more || 0) + 1; };
  for (const el of document.querySelectorAll('main *')) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const cls = (el.getAttribute('class') || '').toString();
    if (/pointer-events-none|blur-|absolute.*-inset/.test(cls)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const text = (el.textContent || '').trim().slice(0, 40);
    const label = { tag: el.tagName.toLowerCase(), cls: cls.slice(0, 90), text };
    if (r.right > vw + 1 || r.left < -1) {
      push({ kind: 'viewport', ...label, left: Math.round(r.left), right: Math.round(r.right) });
      continue;
    }
    const card = el.closest('.gym-card');
    if (card && card !== el) {
      const cr = card.getBoundingClientRect();
      if (r.right > cr.right + 1 || r.left < cr.left - 1) {
        push({ kind: 'card', ...label, left: Math.round(r.left), right: Math.round(r.right), cardRight: Math.round(cr.right), cardLeft: Math.round(cr.left) });
        continue;
      }
    }
    if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && text) {
      push({ kind: 'clip', ...label, scrollW: el.scrollWidth, clientW: el.clientWidth });
    }
  }
  return {
    vw,
    docScrollWidth: doc.scrollWidth,
    docClientWidth: doc.clientWidth,
    mainScrollWidth: main.scrollWidth,
    mainClientWidth: main.clientWidth,
    problems,
  };
}

for (const lang of LANGS) {
  for (const screen of SCREENS) {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.goto('http://127.0.0.1:5201/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
    await page.evaluate((l) => {
      localStorage.setItem('gym_theme_v1:instinct', 'volt');
      localStorage.setItem('love_app_lang', l);
    }, lang);
    await page.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 600));
    if (screen.tab !== 'dashboard') {
      const ok = await page.evaluate((labels) => {
        const b = [...document.querySelectorAll('button')].find((x) => labels.includes((x.textContent || '').trim()));
        if (b) { b.click(); return true; }
        return false;
      }, TABS[screen.tab]);
      if (!ok) console.log('TAB NOT FOUND', lang, screen.name);
      await new Promise((r) => setTimeout(r, 600));
    }
    if (screen.expandRow) {
      await page.evaluate((needle) => {
        const leaf = [...document.querySelectorAll('main *')]
          .filter((x) => x.children.length === 0 && (x.textContent || '').includes(needle)).pop();
        if (!leaf) return false;
        let row = leaf;
        for (let i = 0; i < 8 && row; i++, row = row.parentElement) {
          const c = (row.className || '').toString();
          if (c.includes('rounded-xl') || c.includes('rounded-2xl')) break;
        }
        const btns = row ? [...row.querySelectorAll('button')] : [];
        const btn = btns[btns.length - 1] || btns[0];
        if (!btn) return false;
        btn.click();
        return true;
      }, screen.expandRow);
      await new Promise((r) => setTimeout(r, 500));
    }
    for (const theme of THEMES) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      for (const w of WIDTHS) {
        await page.setViewport({ width: w, height: HEIGHTS[w], deviceScaleFactor: 1 });
        await new Promise((r) => setTimeout(r, 160));
        const m = await page.evaluate(measure);
        const row = { lang, screen: screen.name, theme, width: w, ...m };
        results.push(row);
        const bad = m.problems.length + (m.problems.more || 0);
        console.log(
          [lang, screen.name.padEnd(9), theme.padEnd(10), String(w).padStart(4),
            'doc', String(m.docScrollWidth).padStart(4),
            'main', String(m.mainScrollWidth).padStart(4) + '/' + String(m.mainClientWidth).padStart(4),
            bad ? 'PROBLEMS ' + bad : 'ok'].join(' '),
        );
        if (bad) for (const p of m.problems.slice(0, 4)) console.log('    ', JSON.stringify(p));
      }
    }
  }
}

fs.writeFileSync('/tmp/audit.json', JSON.stringify(results, null, 1));
const total = results.reduce((n, r) => n + r.problems.length + (r.problems.more || 0), 0);
console.log('ROWS', results.length, 'PROBLEM_ROWS', results.filter((r) => r.problems.length).length, 'PROBLEMS', total);
await browser.close();
server.close();
