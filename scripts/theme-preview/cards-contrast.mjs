/**
 * Contrast audit for the member themes.
 *
 * For every text node in the member shell: computed foreground against the
 * nearest painted background, WCAG ratio, and a pass/fail. Catches the case the
 * layout audit cannot: a control that kept its old foreground after a theme
 * repainted the surface under it.
 *
 *   node scripts/theme-preview/contrast.mjs ar,en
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
await new Promise((r) => server.listen(5203, '127.0.0.1', r));

const LANGS = (process.argv[2] || 'ar').split(',');
const THEMES = ['cards', 'volt'];
const TABS = { dashboard: ['الرئيسية', 'Dashboard'], workouts: ['تماريني', 'My Workouts'], upload: ['رفع شيت', 'Upload Sheet'], progress: ['التقدم', 'Progress'], profile: ['الملف الشخصي', 'Profile'] };
const SCREENS = [
  { name: 'dashboard', tab: 'dashboard' },
  { name: 'workout', tab: 'workouts', expandRow: 'Cable Crunches' },
  { name: 'progress', tab: 'progress' },
  { name: 'profile', tab: 'profile' },
];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--hide-scrollbars'],
});
const page = await browser.newPage();

function contrastScan() {
  // Computed colours in this build are often oklch()/oklab(), so convert any CSS
  // colour to sRGB through a canvas rather than parsing rgb() text.
  const cv = document.createElement('canvas');
  cv.width = 1;
  cv.height = 1;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const parse = (c) => {
    if (!c || c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = 'rgba(0,0,0,0)';
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const blend = (top, bottom) => {
    const a = top.a;
    return {
      r: top.r * a + bottom.r * (1 - a),
      g: top.g * a + bottom.g * (1 - a),
      b: top.b * a + bottom.b * (1 - a),
      a: 1,
    };
  };
  const ratio = (a, b) => {
    const l1 = lum(a);
    const l2 = lum(b);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  };

  const paintedBackground = (el) => {
    let node = el;
    let stack = [];
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      const bg = parse(cs.backgroundColor);
      const hasImage = cs.backgroundImage && cs.backgroundImage !== 'none';
      // A gradient over an opaque base still tells us the painted colour; only
      // an image with a transparent base is unmeasurable.
      if (hasImage && (!bg || bg.a < 0.98)) return { color: null, image: true, node };
      if (bg && bg.a > 0.02) {
        stack.push(bg);
        if (bg.a >= 0.98) break;
      }
      node = node.parentElement;
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = stack.length - 1; i >= 0; i--) base = blend(stack[i], base);
    return { color: base, image: false };
  };

  const out = [];
  const walker = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const text = (n.textContent || '').trim();
    if (!text) continue;
    const el = n.parentElement;
    if (!el) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.15) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    // WCAG exempts disabled controls, but a person still has to read the action
    // they are about to unlock, so a disabled label is measured like any other.
    const fgRaw = parse(cs.color);
    if (!fgRaw) continue;
    const bgInfo = paintedBackground(el);
    if (!bgInfo.color) continue; // gradient or image: skip, not comparable
    // An ancestor's opacity fades the label into its own surface, which the
    // element's own computed opacity never shows.
    let ancestorOpacity = 1;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const o = parseFloat(getComputedStyle(n).opacity);
      if (Number.isFinite(o)) ancestorOpacity *= o;
    }
    let fg = fgRaw.a < 0.98 ? blend(fgRaw, bgInfo.color) : fgRaw;
    if (ancestorOpacity < 0.99) fg = blend({ ...fg, a: ancestorOpacity }, bgInfo.color);
    const cr = ratio(fg, bgInfo.color);
    const size = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = size >= 24 || (bold && size >= 18.5);
    const need = large ? 3 : 4.5;
    if (cr < need) {
      out.push({
        text: text.slice(0, 34),
        cls: (el.getAttribute('class') || '').toString().slice(0, 70),
        tag: el.tagName.toLowerCase(),
        fg: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
        bg: `rgb(${Math.round(bgInfo.color.r)},${Math.round(bgInfo.color.g)},${Math.round(bgInfo.color.b)})`,
        ratio: Math.round(cr * 100) / 100,
        need,
        size: Math.round(size),
      });
    }
  }
  return out;
}

const results = [];
for (const lang of LANGS) {
  for (const screen of SCREENS) {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.goto('http://127.0.0.1:5203/scripts/theme-preview/index.html', { waitUntil: 'networkidle0' });
    await page.evaluate((l) => {
      localStorage.setItem('gym_theme_v1:instinct', 'volt');
      localStorage.setItem('love_app_lang', l);
    }, lang);
    await page.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 600));
    if (screen.tab !== 'dashboard') {
      await page.evaluate((labels) => {
        const b = [...document.querySelectorAll('button')].find((x) => labels.includes((x.textContent || '').trim()));
        if (b) b.click();
      }, TABS[screen.tab]);
      await new Promise((r) => setTimeout(r, 1400));
    }
    if (screen.expandRow) {
      await page.evaluate((needle) => {
        const leaf = [...document.querySelectorAll('main *')].filter((x) => x.children.length === 0 && (x.textContent || '').includes(needle)).pop();
        if (!leaf) return;
        let row = leaf;
        for (let i = 0; i < 8 && row; i++, row = row.parentElement) {
          const c = (row.className || '').toString();
          if (c.includes('rounded-xl') || c.includes('rounded-2xl')) break;
        }
        const btns = row ? [...row.querySelectorAll('button')] : [];
        (btns[btns.length - 1] || btns[0] || { click() {} }).click();
      }, screen.expandRow);
      await new Promise((r) => setTimeout(r, 500));
    }
    for (const theme of THEMES) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      // scroll the whole screen so lazily mounted panels exist before the scan
      await page.evaluate(async () => {
        const m = document.querySelector('main');
        if (!m) return;
        const step = Math.max(200, Math.floor(m.clientHeight * 0.8));
        for (let y = 0; y < m.scrollHeight; y += step) {
          m.scrollTo({ top: y, behavior: 'instant' });
          await new Promise((r) => setTimeout(r, 60));
        }
        m.scrollTo({ top: 0, behavior: 'instant' });
      });
      await new Promise((r) => setTimeout(r, 400));
      const fails = await page.evaluate(contrastScan);
      results.push({ lang, screen: screen.name, theme, fails });
      console.log(`${lang} ${screen.name.padEnd(9)} ${theme.padEnd(10)} contrast failures: ${fails.length}`);
      for (const f of fails.slice(0, 14)) console.log('    ', JSON.stringify(f));
    }
  }
}

fs.writeFileSync('/tmp/cards-contrast.json', JSON.stringify(results, null, 1));
const byTheme = {};
for (const r of results) byTheme[r.theme] = (byTheme[r.theme] || 0) + r.fails.length;
console.log('TOTAL', results.reduce((n, r) => n + r.fails.length, 0), JSON.stringify(byTheme));
await browser.close();
server.close();
