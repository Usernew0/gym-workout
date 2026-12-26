/** Screenshots + click-every-muscle proof for the BodyMap preview build. */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), 'dist');
const outDir = process.argv[2] || '/tmp/body-map-shots';
fs.mkdirSync(outDir, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/scripts/body-map-preview/index.html';
  const file = path.join(root, p);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(5217, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/opt/meta-chromium/chrome', headless: 'new', protocolTimeout: 120000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--no-zygote', '--disable-gpu', '--user-data-dir=/home/hatch/workspace/.chrome-profile-tmp'],
});
const page = await browser.newPage();
const url = 'http://127.0.0.1:5217/';

// Click every muscle region on the combined map and confirm selection follows.
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 800));
const clicks = await page.evaluate(async () => {
  const results = [];
  const groups = [...document.querySelectorAll('#combined-map path')].filter((g) => g.querySelector(':scope > title'));
  for (const g of groups) {
    const title = g.querySelector(':scope > title').textContent;
    g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    results.push({ title, selected: document.getElementById('selected-muscle').textContent });
  }
  return results;
});
console.log('CLICKS', JSON.stringify(clicks, null, 1));

for (const [name, w, h] of [['mobile', 390, 844], ['desktop', 1280, 900]]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 800));
  const combined = await page.$('#combined-map');
  await combined.screenshot({ path: path.join(outDir, `combined-${name}.png`) });
  await page.screenshot({ path: path.join(outDir, `all-muscles-${name}.png`), fullPage: true });
  console.log('shot', name);
}
await browser.close();
server.close();
