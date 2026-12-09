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
  const file = `/tmp/shots/${shot.name}.png`;
  await page.screenshot({ path: file });
  console.log('shot', file);
}
await browser.close();
server.close();
