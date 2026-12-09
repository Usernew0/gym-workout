import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = 'dist-preview';
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.woff2':'font/woff2', '.png':'image/png', '.svg':'image/svg+xml', '.json':'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(5199, '127.0.0.1', r));

const spec = JSON.parse(process.argv[2]);
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();
const TABS = { dashboard: ['الرئيسية','Dashboard'], workouts: ['تماريني','My Workouts'], weight: ['وزن الجسم','Body Weight'], upload: ['رفع شيت','Upload Sheet'], progress: ['التقدم','Progress'], profile: ['الملف الشخصي','Profile'] };
for (const shot of spec) {
  await page.setViewport({ width: shot.w, height: shot.h, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:5199/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
  await page.evaluate((t, l) => { localStorage.setItem('gym_theme_v1:instinct', t); localStorage.setItem('love_app_lang', l); }, shot.theme, shot.lang);
  await page.reload({ waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 700));
  if (shot.tab && shot.tab !== 'dashboard') {
    const ok = await page.evaluate((labels) => {
      const btns = [...document.querySelectorAll('button')];
      const b = btns.find(x => labels.includes((x.textContent || '').trim()));
      if (b) { b.click(); return true; }
      return false;
    }, TABS[shot.tab]);
    if (!ok) console.log('TAB NOT FOUND', shot.tab);
    await new Promise(r => setTimeout(r, 700));
  }
  if (shot.expandRow) {
    const ok = await page.evaluate((needle) => {
      const leaf = [...document.querySelectorAll('main *')]
        .filter((x) => x.children.length === 0 && (x.textContent || '').includes(needle))
        .pop();
      if (!leaf) return false;
      let row = leaf;
      for (let i = 0; i < 8 && row; i++, row = row.parentElement) {
        if ((row.className || '').toString().includes('rounded-xl') || (row.className || '').toString().includes('rounded-2xl')) break;
      }
      const btns = row ? [...row.querySelectorAll('button')] : [];
      const btn = btns[btns.length - 1] || btns[0];
      if (!btn) return false;
      btn.click();
      return true;
    }, shot.expandRow);
    if (!ok) console.log('EXPAND TARGET NOT FOUND', shot.expandRow);
    await new Promise((r) => setTimeout(r, 600));
  }
  if (shot.click) {
    const clicked = await page.evaluate((needle) => {
      const els = [...document.querySelectorAll('button, a, [role="button"]')];
      const el = els.find((x) => {
        const t = ((x.getAttribute('aria-label') || '') + ' ' + (x.getAttribute('title') || '') + ' ' + (x.textContent || '')).trim();
        return t.toLowerCase().includes(String(needle).toLowerCase());
      });
      if (!el) return false;
      el.click();
      return true;
    }, shot.click);
    console.log(clicked ? 'CLICKED ' + shot.click : 'CLICK NOT FOUND ' + shot.click);
    await new Promise((r) => setTimeout(r, 600));
  }
  if (shot.scrollTo) {
    await page.evaluate((needle) => {
      const scroller = document.querySelector('main');
      const el = [...document.querySelectorAll('main *')].find((x) => x.children.length === 0 && (x.textContent || '').includes(needle));
      if (!el) return;
      const top = el.getBoundingClientRect().top + (scroller ? scroller.scrollTop : 0) - 140;
      (scroller || window).scrollTo({ top, behavior: 'instant' });
    }, shot.scrollTo);
    await new Promise((r) => setTimeout(r, 400));
  }
  if (shot.probe) {
    const info = await page.evaluate((needle) => {
      const out = [];
      const scope = document.querySelector('main') || document.body;
      out.push({ mainFound: !!document.querySelector('main'), total: scope.querySelectorAll('*').length, bodyText: document.body.textContent.length });
      scope.querySelectorAll('*').forEach((el) => {
        if ((el.textContent || '').includes(needle)) {
          out.push({ tag: el.tagName, n: el.children.length, cls: String(el.className).slice(0, 200), color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor });
        }
      });
      return out.slice(-4);
    }, shot.probe);
    console.log('PROBE', JSON.stringify(info));
  }
  if (shot.fullContent) {
    // The member shell scrolls inside <main>, so a plain screenshot only ever
    // captures one viewport. Let the page grow, then size the viewport to the
    // whole screen so the image is the entire screen, uncropped.
    await page.evaluate(() => {
      const m = document.querySelector('main');
      if (!m) return;
      m.style.overflow = 'visible';
      m.style.height = 'auto';
      m.style.maxHeight = 'none';
      document.body.style.overflow = 'visible';
      document.documentElement.style.overflow = 'visible';
    });
    await new Promise((r) => setTimeout(r, 250));
    const h = await page.evaluate(() => Math.ceil(Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
      (document.querySelector('main') || {}).scrollHeight || 0,
    )));
    const hh = Number.isFinite(h) && h > 200 ? Math.min(h, 6000) : 1600;
    await page.setViewport({ width: shot.w, height: hh, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 350));
  }
  const file = `/tmp/shots/${shot.name}.png`;
  await page.screenshot({ path: file, fullPage: !!shot.fullPage });
  console.log('shot', file);
}
await browser.close();
server.close();
