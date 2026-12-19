import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root='dist-preview';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end('nf');return;}res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(5215,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();
await page.setViewport({width:390,height:900,deviceScaleFactor:1});
await page.goto('http://127.0.0.1:5215/scripts/theme-preview/index.html',{waitUntil:'networkidle0'});
await page.evaluate(()=>{localStorage.setItem('gym_theme_v1:instinct','current');localStorage.setItem('love_app_lang','ar');});
await page.reload({waitUntil:'networkidle0'});
await new Promise(r=>setTimeout(r,700));
await page.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim().includes('تماريني'));b?.click();});
await new Promise(r=>setTimeout(r,700));
await page.evaluate(()=>{const b=[...document.querySelectorAll("[aria-label^='افتح']")].slice(0,2);b.forEach(x=>x.click());});
await new Promise(r=>setTimeout(r,700));
const out=await page.evaluate(()=>{
  const res=[];
  const scope=document.querySelector('main')||document.body;
  const w=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
  let n;
  while((n=w.nextNode())){
    const t=(n.textContent||'').trim();
    if(!t||!t.includes('Week'))continue;
    const el=n.parentElement;
    let chain=[];let p=el;for(let i=0;i<3&&p;i++){chain.push(p.tagName+'.'+(p.className||'').toString().slice(0,40));p=p.parentElement;}
    res.push({t,chain});
  }
  return res.slice(0,8);
});
console.log(JSON.stringify(out,null,1));
await browser.close();server.close();
