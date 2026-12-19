/** Prints every visible line of a member screen, in Arabic and English, for line-by-line comparison. */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root='dist-preview';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end('nf');return;}res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(5216,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const tab=process.argv[2]||'التقدم';
for (const lang of ['ar','en']) {
  const page=await browser.newPage();
  await page.setViewport({width:1000,height:1400,deviceScaleFactor:1});
  await page.goto('http://127.0.0.1:5216/scripts/theme-preview/index.html',{waitUntil:'networkidle0'});
  await page.evaluate((l)=>{localStorage.setItem('gym_theme_v1:instinct','current');localStorage.setItem('love_app_lang',l);},lang);
  await page.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,1200));
  await page.evaluate((t)=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes(t));b?.click();}, lang==='ar'?tab:(process.argv[3]||'Progress'));
  await new Promise(r=>setTimeout(r,1500));
  const lines=await page.evaluate(()=>{
    const out=[];
    const scope=document.querySelector('main')||document.body;
    const w=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
    let n;
    while((n=w.nextNode())){
      const t=(n.textContent||'').replace(/\s+/g,' ').trim();
      if(!t||t.length<3) continue;
      out.push(t);
    }
    return out;
  });
  console.log('===== '+lang);
  lines.forEach((l,i)=>console.log(String(i).padStart(3),l));
  await page.close();
}
await browser.close();server.close();
