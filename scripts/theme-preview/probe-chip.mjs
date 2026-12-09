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
await new Promise(r => server.listen(5202, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 1200, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:5202/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
await page.evaluate(() => { localStorage.setItem('gym_theme_v1:instinct','calm'); localStorage.setItem('love_app_lang','ar'); });
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));
await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => ['تماريني','My Workouts'].includes((x.textContent||'').trim())); if (b) b.click(); });
await new Promise(r => setTimeout(r, 800));
const out = await page.evaluate(() => {
  const hits = [];
  document.querySelectorAll('*').forEach(el => {
    const t = (el.textContent || '').trim();
    if (el.children.length === 0 && t.includes('Day1')) {
      hits.push({ tag: el.tagName, text: t, cls: String(el.className).slice(0, 160), color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor });
    }
  });
  return { hits: hits.slice(0, 4), bodyLen: document.body.textContent.length };
});
console.log(JSON.stringify(out, null, 1));
await browser.close(); server.close();
