import puppeteer from 'puppeteer-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root='dist-preview';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.json':'application/json'};
const server=http.createServer((req,res)=>{const p=decodeURIComponent(req.url.split('?')[0]);const f=path.join(root,p);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(5199,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage();
await p.setViewport({width:390,height:844,deviceScaleFactor:1});
await p.goto('http://127.0.0.1:5199/scripts/theme-preview/index.html',{waitUntil:'networkidle0'});
await p.evaluate(()=>{localStorage.setItem('gym_theme_v1:instinct','poster');localStorage.setItem('love_app_lang','ar');});
await p.reload({waitUntil:'networkidle0'});
await new Promise(r=>setTimeout(r,700));
const out = await p.evaluate(() => {
  const hit = [...document.querySelectorAll('*')].find(el => el.children.length < 6 && (el.textContent||'').includes('TORSO A'));
  const chain = [];
  let el = hit;
  for (let i = 0; i < 5 && el; i++, el = el.parentElement) {
    chain.push({ tag: el.tagName, cls: (el.getAttribute('class')||'').slice(0, 220), band: el.getAttribute('data-band') });
  }
  // also: every button in the member shell whose text is non-empty, with its classes
  const btns = [...document.querySelectorAll('button')].slice(0, 40).map(x => ({ text: (x.textContent||'').trim().slice(0, 24), cls: (x.getAttribute('class')||'').slice(0, 90) }));
  return { chain, btns };
});
console.log(JSON.stringify(out, null, 1).slice(0, 4000));
await b.close(); server.close();
