/**
 * Lists every user-visible string on the member screens that still renders in
 * Latin script while the app is in Arabic. Text nodes, placeholders, titles and
 * aria-labels are all included; pass a lang as argv[2] (default ar).
 */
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
await new Promise(r => server.listen(5201, '127.0.0.1', r));

const lang = process.argv[2] || 'ar';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
const TABS = { dashboard: ['الرئيسية','Dashboard'], workouts: ['تماريني','My Workouts'], weight: ['وزن الجسم','Body Weight'], upload: ['رفع شيت','Upload Sheet'], progress: ['التقدم','Progress'], profile: ['الملف الشخصي','Profile'] };
await page.setViewport({ width: 390, height: 900, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:5201/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
await page.evaluate((l) => { localStorage.setItem('gym_theme_v1:instinct', 'current'); localStorage.setItem('love_app_lang', l); }, lang);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 700));

for (const [tab, labels] of Object.entries(TABS)) {
  if (tab !== 'dashboard') {
    const ok = await page.evaluate((ls) => {
      const b = [...document.querySelectorAll('button')].find(x => ls.includes((x.textContent || '').trim()));
      if (b) { b.click(); return true; }
      return false;
    }, labels);
    if (!ok) { console.log('== ' + tab + ' TAB NOT FOUND'); continue; }
    await new Promise(r => setTimeout(r, 700));
  }
  if (tab === 'workouts') {
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll("[aria-label^='Expand']")].slice(0, 2);
      btns.forEach((b) => b.click());
    });
    await new Promise(r => setTimeout(r, 600));
  }
  const found = await page.evaluate(() => {
    const out = new Set();
    const scope = document.querySelector('main') || document.body;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = (n.textContent || '').trim();
      if (!t) continue;
      if (!/[A-Za-z]{2,}/.test(t)) continue;
      const el = n.parentElement;
      if (!el) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || el.offsetParent === null) continue;
      out.add('text: ' + t.replace(/\s+/g, ' ').slice(0, 110));
    }
    scope.querySelectorAll('input, textarea, select, button, [title], [aria-label]').forEach((el) => {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      const ph = el.getAttribute('placeholder');
      if (ph && /[A-Za-z]{2,}/.test(ph)) out.add('placeholder: ' + ph.slice(0, 110));
      const ti = el.getAttribute('title');
      if (ti && /[A-Za-z]{2,}/.test(ti)) out.add('title: ' + ti.slice(0, 110));
      const al = el.getAttribute('aria-label');
      if (al && /[A-Za-z]{2,}/.test(al)) out.add('aria: ' + al.slice(0, 110));
    });
    return [...out];
  });
  console.log('== ' + tab + ' (' + found.length + ')');
  for (const f of found) console.log('   ' + f);
}
await browser.close();
server.close();
