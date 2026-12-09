// Downloads the Arabic + Latin woff2 subsets used by the member themes into
// public/fonts and regenerates src/styles/fonts.css. Run: node scripts/fetch-fonts.mjs
// Licences live in public/fonts/licenses/ (OFL).
import fs from 'fs';
import path from 'path';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const OUT = 'public/fonts';
const families = [
  { q: 'Plus+Jakarta+Sans:wght@400..700', slug: 'plus-jakarta-sans', subsets: ['latin'] },
  { q: 'Playfair+Display:ital,wght@0,600..700;1,600..700', slug: 'playfair-display', subsets: ['latin'] },
  { q: 'Cairo:wght@400..700', slug: 'cairo', subsets: ['arabic', 'latin'] },
  { q: 'Reem+Kufi:wght@400..700', slug: 'reem-kufi', subsets: ['arabic', 'latin'] },
  { q: 'Oswald:wght@400..700', slug: 'oswald', subsets: ['latin'] },
  { q: 'Noto+Sans+Arabic:wght@400..900', slug: 'noto-sans-arabic', subsets: ['arabic', 'latin'] },
  { q: 'Roboto+Mono:wght@400..700', slug: 'roboto-mono', subsets: ['latin'] },
  { q: 'Archivo+Black', slug: 'archivo-black', subsets: ['latin'] },
  { q: 'Barlow+Condensed:wght@600;700;800', slug: 'barlow-condensed', subsets: ['latin'] },
  { q: 'Inter:wght@400..600', slug: 'inter', subsets: ['latin'] },
];

const out = [];
let total = 0;
for (const fam of families) {
  const cssUrl = `https://fonts.googleapis.com/css2?family=${fam.q}&display=swap`;
  const css = await (await fetch(cssUrl, { headers: { 'User-Agent': UA } })).text();
  const blocks = css.split('@font-face').slice(1);
  const comments = [...css.matchAll(/\/\*\s*([a-z-]+)\s*\*\//g)].map(m => m[1]);
  // Re-pair: walk the raw css, tracking the last comment before each @font-face
  const re = /\/\*\s*([a-z-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const subset = m[1];
    if (!fam.subsets.includes(subset)) continue;
    const body = m[2];
    const url = (body.match(/url\((https:[^)]+)\)/) || [])[1];
    if (!url) continue;
    const style = (body.match(/font-style:\s*([a-z]+)/) || [])[1] || 'normal';
    const weight = (body.match(/font-weight:\s*([0-9 ]+);/) || [])[1] || '400';
    const range = (body.match(/unicode-range:\s*([^;]+);/) || [])[1];
    const fname = `${fam.slug}-${subset}-${style}-${weight.replace(/\s+/g, '_')}.woff2`;
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    fs.writeFileSync(path.join(OUT, fname), buf);
    total += buf.length;
    out.push({ family: fam.slug, style, weight, range, file: fname, bytes: buf.length });
    console.log(`${fname}\t${(buf.length / 1024).toFixed(1)}KB`);
  }
}
fs.writeFileSync('/tmp/fonts-manifest.json', JSON.stringify(out, null, 2));
console.log('TOTAL KB', (total / 1024).toFixed(1), 'files', out.length);
