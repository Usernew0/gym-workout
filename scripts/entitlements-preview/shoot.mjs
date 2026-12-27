/**
 * Screenshot runner for the entitlements proof.
 *
 * Usage: node scripts/entitlements-preview/shoot.mjs '<json spec>'
 * Spec: { root: 'dist-preview', shots: [{ name, url, w, h, scenario, click, scrollTo, fullContent, wait }] }
 * Writes PNGs to /tmp/shots/.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const spec = JSON.parse(process.argv[2]);
const root = spec.root || 'dist-preview';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(5201, '127.0.0.1', r));

fs.mkdirSync('/tmp/shots', { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});

for (const shot of spec.shots) {
  const page = await browser.newPage();
  await page.setViewport({ width: shot.w || 390, height: shot.h || 844, deviceScaleFactor: 2 });
  if (shot.scenario) {
    await page.evaluateOnNewDocument((s) => {
      window.__PREVIEW_SCENARIO = s;
    }, shot.scenario);
  }
  await page.evaluateOnNewDocument((lang, theme) => {
    localStorage.setItem('love_app_lang', lang);
    if (theme) localStorage.setItem('gym_theme_v1:instinct', theme);
  }, shot.lang || 'ar', shot.storedTheme || '');
  await page.goto(`http://127.0.0.1:5201${shot.url}`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, shot.wait || 800));

  if (shot.tab) {
    const ok = await page.evaluate((label) => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim().includes(label));
      if (b) { b.click(); return true; }
      return false;
    }, shot.tab);
    console.log(ok ? 'TAB ' + shot.tab : 'TAB NOT FOUND ' + shot.tab);
    await new Promise((r) => setTimeout(r, 700));
  }

  if (shot.click) {
    const ok = await page.evaluate((needle) => {
      const els = [...document.querySelectorAll('button, a, [role="button"]')].filter((x) => !x.disabled);
      const el = els.find((x) => ((x.getAttribute('aria-label') || '') + ' ' + (x.textContent || '')).toLowerCase().includes(String(needle).toLowerCase()));
      if (!el) return false;
      el.click();
      return true;
    }, shot.click);
    console.log(ok ? 'CLICKED ' + shot.click : 'CLICK NOT FOUND ' + shot.click);
    await new Promise((r) => setTimeout(r, 600));
  }

  if (shot.scrollTo) {
    const landed = await page.evaluate((needle) => {
      const leaves = [...document.querySelectorAll('#root *')].filter(
        (x) => x.children.length === 0 && (x.textContent || '').includes(needle)
      );
      const el = leaves[leaves.length - 1];
      if (!el) return { found: false };
      // The member shell scrolls inside <main>, the admin page scrolls the window.
      let node = el.parentElement;
      let scroller = null;
      while (node && node !== document.body) {
        const st = getComputedStyle(node);
        if (/(auto|scroll)/.test(st.overflowY) && node.scrollHeight > node.clientHeight + 4) {
          scroller = node;
          break;
        }
        node = node.parentElement;
      }
      const rect = el.getBoundingClientRect();
      if (scroller) scroller.scrollTop += rect.top - 140;
      else window.scrollTo({ top: rect.top + window.scrollY - 140, behavior: 'instant' });
      return {
        found: true,
        inScroller: Boolean(scroller),
        y: Math.round(scroller ? scroller.scrollTop : window.scrollY),
        text: (el.textContent || '').slice(0, 50),
      };
    }, shot.scrollTo);
    console.log('SCROLL', JSON.stringify(landed));
    await new Promise((r) => setTimeout(r, 500));
  }

  if (shot.fullContent) {
    await page.evaluate(() => {
      const m = document.querySelector('main');
      if (m) { m.style.overflow = 'visible'; m.style.height = 'auto'; m.style.maxHeight = 'none'; }
      document.body.style.overflow = 'visible';
      document.documentElement.style.overflow = 'visible';
    });
    await new Promise((r) => setTimeout(r, 250));
    const h = await page.evaluate(() => Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, (document.querySelector('main') || {}).scrollHeight || 0)));
    const hh = Number.isFinite(h) && h > 200 ? Math.min(h, 6000) : 1600;
    await page.setViewport({ width: shot.w || 390, height: hh, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 350));
  }

  const file = `/tmp/shots/${shot.name}.png`;
  await page.screenshot({ path: file, fullPage: !!shot.fullPage });
  const text = await page.evaluate(() => (document.body.textContent || '').replace(/\s+/g, ' ').slice(0, 400));
  console.log('shot', file, '| text:', text.slice(0, 180));
  await page.close();
}

await browser.close();
server.close();
