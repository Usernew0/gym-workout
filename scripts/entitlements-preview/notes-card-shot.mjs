/**
 * The workouts screen with the session-notes card in frame and a saved note, so the
 * «آخر تحديث» line the card prints after a save is on screen.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root='dist-preview';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end('nf');return;}res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(5219,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none','--hide-scrollbars']});
const page=await browser.newPage();
await page.setViewport({width:1000,height:1500,deviceScaleFactor:2});
await page.evaluateOnNewDocument((sc)=>{globalThis.__PREVIEW_SCENARIO=sc;localStorage.setItem('love_app_lang','ar');localStorage.setItem('gym_theme_v1:instinct','current');},JSON.parse(process.env.SCENARIO||'{}'));
await page.goto('http://127.0.0.1:5219/scripts/theme-preview/index.html',{waitUntil:'networkidle0'});
await new Promise(r=>setTimeout(r,1600));
await page.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('تماريني'));b?.click();});
await new Promise(r=>setTimeout(r,1200));

// Save a session note, so the card prints its «آخر تحديث» line.
// The card's note field only exists once its checkbox is on.
await page.evaluate(()=>{
  const label=[...document.querySelectorAll('label')].find(l=>(l.textContent||'').includes('ملاحظات الجلسة'));
  const cb=label?.querySelector('input[type=checkbox]');
  if(cb && !cb.checked) cb.click();
});
await new Promise(r=>setTimeout(r,900));

const typed = await page.evaluate(()=>{
  const ta=[...document.querySelectorAll('textarea')].find(t=>(t.getAttribute('aria-label')||'').includes('ملاحظات الجلسة'));
  if(!ta) return false;
  const setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;
  setter.call(ta,'تمرين حلو النهارده، الكتف كان أقوى.');
  ta.dispatchEvent(new Event('input',{bubbles:true}));
  ta.dispatchEvent(new Event('blur',{bubbles:true}));
  return true;
});
await new Promise(r=>setTimeout(r,600));
// Save it through the card's own button, which is what stamps «آخر تحديث».
await page.evaluate(()=>{
  const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('احفظ الملاحظات'));
  b?.click();
});
await new Promise(r=>setTimeout(r,1400));

const info = await page.evaluate(()=>{
  const out={scrollers:[]};
  for (const el of document.querySelectorAll('#root *')) {
    const st=getComputedStyle(el);
    if(/(auto|scroll)/.test(st.overflowY) && el.scrollHeight>el.clientHeight+4){
      out.scrollers.push({cls:(el.className||'').toString().slice(0,40), sh:el.scrollHeight, ch:el.clientHeight});
      el.scrollTop = el.scrollHeight;
    }
  }
  window.scrollTo(0, document.body.scrollHeight);
  return out;
});
await new Promise(r=>setTimeout(r,800));
await page.screenshot({path:'/tmp/shots/notes-desktop.png'});
console.log(JSON.stringify({typed, ...info}));
await browser.close();server.close();
