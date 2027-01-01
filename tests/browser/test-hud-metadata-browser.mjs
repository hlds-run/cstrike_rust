import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;assert.ok(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);const manifest=await fs.readFile(REPLAY_CATALOG),map=await fs.readFile(REPLAY_BSP),wad=await fs.readFile(REPLAY_WAD);
const gl=process.env.BACKEND==='webgl2';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const out=process.env.REPLAY_SCREENSHOTS||"/tmp";
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
 page.on('console',e=>{if(e.type()==='error'&&!e.text().includes('404'))console.log('CONSOLE',e.text())});
 await page.route('**/stock-assets/v1/**',async r=>{
  const p=new URL(r.request().url()).pathname.split('/stock-assets/v1/')[1];let b;
  if(p==='manifest.json')b=manifest;else if(p==='maps/de_dust2.bsp')b=map;else if(p==='maps/de_dust2.wad')b=wad;else if(p==='wads/decals.wad')b=await fs.readFile(REPLAY_ASSETS+'/'+p);
  else if(/^(gfx\/env\/des[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[pvw]_[a-z0-9_]+\.mdl|models\/(rshell|pshell|shell|shotgunshell)\.mdl|sprites\/[a-z0-9_]+\.spr|sound\/[a-z0-9_/.-]+\.wav)$/.test(p)){try{b=await fs.readFile(REPLAY_ASSETS+'/'+p)}catch{}}
  return r.fulfill(b?{body:b,headers:{'Access-Control-Allow-Origin':'*'},contentType:p==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await page.goto(process.env.REPLAY_URL||'http://127.0.0.1:8080/');
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.getByText('Stock map loaded; exact historical revision not guaranteed.').waitFor({timeout:90000});

 await page.locator('#seek').fill('900.8');await page.locator('#view3').click();
 await page.waitForFunction(()=>document.querySelector('#roundClock').textContent==='C4'&&document.querySelector('#view3d').dataset.cameraPose,null,{timeout:60000});
 const n=await page.locator('#roundNumber').textContent();console.log('Planted timer',n);
 await page.keyboard.down('Tab');await page.locator('[data-score-tab="combat"]').click();
 const cols=await page.locator('#scoreboardColumns th').allTextContents();console.log('Details columns',cols);assert(cols.includes('Recorded damage taken')&&cols.includes('Location')&&cols.includes('Observer')&&!cols.includes('ADR'));
 assert((await page.locator('#scoreboardRows').innerText()).includes('Player')||(await page.locator('#scoreboardRows').innerText()).includes('Spectating'));
 await page.keyboard.up('Tab');await page.locator('#scoreboardClose').click();
 await page.locator('#seek').fill('937.4');await page.waitForFunction(()=>document.querySelector('#roundClock').textContent!=='C4');
 await page.locator('#seek').fill('900.8');await page.waitForFunction(()=>document.querySelector('#roundClock').textContent==='C4');
 assert.equal(await page.locator('#roundNumber').textContent(),n);
 assert.deepEqual(errors,[]);console.log('PASS',gl?'gl':'gpu','recorded bomb timer, rewind, additional scoreboard metadata');
}finally{await browser.close()}
