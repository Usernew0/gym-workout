import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const css = fs.readFileSync(process.argv[2], 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<div data-theme="volt"><span id="vchip" class="bg-amber-500/10 border border-amber-500/30 text-amber-300">volt warn</span><span id="vdot" class="bg-amber-400">d</span></div>
<div data-theme="poster"><span id="pchip" class="bg-amber-500/10 border border-amber-500/30 text-amber-300">poster warn</span><span id="ptxt" class="text-amber-400">t</span></div>
<div data-theme="current"><span id="cchip" class="bg-amber-500/10 border border-amber-500/30 text-amber-300">classic warn</span></div>
<div data-theme="calm"><span id="kchip" class="bg-amber-500/10 border border-amber-500/30 text-amber-300">calm warn</span></div>
<div data-theme="scoreboard"><span id="schip" class="bg-amber-500/10 border border-amber-500/30 text-amber-300">sb warn</span></div>
</body></html>`;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setContent(html, { waitUntil: 'load' });
const out = await p.evaluate(() => {
  const g = (id) => { const e = document.getElementById(id); const s = getComputedStyle(e); return { color: s.color, bg: s.backgroundColor, border: s.borderTopColor }; };
  return { volt: g('vchip'), voltDot: g('vdot'), poster: g('pchip'), posterText: g('ptxt'), classic: g('cchip'), calm: g('kchip'), scoreboard: g('schip') };
});
console.log(JSON.stringify(out));
await b.close();
