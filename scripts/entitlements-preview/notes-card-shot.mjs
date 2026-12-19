/** The whole workouts screen with the session-notes card in frame. */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root='dist-preview';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end('nf');return;}res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(5218,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none','--hide-scrollbars']});
const page=await browser.newPage();
await page.setViewport({width:1000,height:1500,deviceScaleFactor:2});
await page.evaluateOnNewDocument((sc)=>{globalThis.__PREVIEW_SCENARIO=sc;localStorage.setItem('love_app_lang','ar');localStorage.setItem('gym_theme_v1:instinct','current');},JSON.parse(process.env.SCENARIO||'{}'));
await page.goto('http://127.0.0.1:5218/scripts/theme-preview/index.html',{waitUntil:'networkidle0'});
await new Promise(r=>setTimeout(r,1600));
await page.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('تماريني'));b?.click();});
await new Promise(r=>setTimeout(r,1200));
// The shell scrolls inside its own container: take that one to the notes card.
const info = await page.evaluate(()=>{
  const el=[...document.querySelectorAll('#root *')].find(e=>e.children.length===0&&(e.textContent||'').includes('ملاحظات الجلسة'));
  if(!el) return {found:false};
  let node=el.parentElement, scroller=null;
  while(node&&node!==document.body){const st=getComputedStyle(node);if(/(auto|scroll)/.test(st.overflowY)&&node.scrollHeight>node.clientHeight+4){scroller=node;break;}node=node.parentElement;}
  if(scroller){scroller.scrollTop = el.getBoundingClientRect().top + scroller.scrollTop - 200; return {found:true, scroller:true, top:Math.round(scroller.scrollTop), h:scroller.scrollHeight, client:scroller.clientHeight};}
  return {found:true, scroller:false};
});
await new Promise(r=>setTimeout(r,700));
await page.screenshot({path:'/tmp/shots/workouts-all.png'});
console.log(JSON.stringify(info));
await browser.close();server.close();
