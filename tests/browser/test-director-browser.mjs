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

 await page.locator('#seek').fill('90.25');await page.locator('#view3').click();
 await page.locator('#observerSettings summary').click();await page.locator('#directorFollow').check();
 const state=page.locator('#directorStatus'),banner=page.locator('#directorIndicator');
 async function seekTarget(t,slot){await page.locator('#seek').fill(String(t));await page.waitForFunction(({t,slot})=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.25&&document.querySelector('#directorStatus').dataset.directorTarget===String(slot),{t,slot},{timeout:60000});assert((await banner.textContent()).includes('Director'));assert.equal(await page.locator('.player.selected').getAttribute('data-slot'),String(slot));}
 await page.locator('#observerSettings summary').click();
 await seekTarget(90.25,6);assert.equal(await state.getAttribute('data-spectators'),'7075');
 await seekTarget(94.2,5);await seekTarget(104.25,10);await seekTarget(94.2,5);
 await seekTarget(104.25,10);
 await page.locator('.player[data-slot="5"]').click();
 assert.equal(await page.locator('#directorFollow').isChecked(),false);
 await page.locator('#seek').fill('94.2');await page.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-94.2)<.2);
 await page.locator('#seek').fill('104.25');await page.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-104.25)<.2);
 assert.equal(await page.locator('.player.selected').getAttribute('data-slot'),'5');
 await page.locator('#seek').fill('128.0');await page.waitForFunction(()=>document.querySelector('#directorStatus').dataset.recordedScale==='0.5');
 await page.locator('#observerSettings summary').click();await page.locator('#directorTimescale').check();await page.locator('#observerSettings summary').click();
 assert.equal(await state.getAttribute('data-effective-rate'),'0.5');assert((await banner.textContent()).includes('0.5×'));
 const getTime=()=>page.locator('#seek').inputValue().then(Number);
 const start=await getTime();await page.keyboard.press('Space');await page.waitForTimeout(700);await page.keyboard.press('Space');const delta=(await getTime())-start;
 console.log('Measured recorded half-speed advance',delta);assert(delta>.12&&delta<.60);
 await page.locator('#seek').fill('129.8');await page.waitForFunction(()=>document.querySelector('#directorStatus').dataset.effectiveRate==='1');
 await page.locator('#seek').fill('128.2');await page.waitForFunction(()=>document.querySelector('#directorStatus').dataset.effectiveRate==='0.5');
 await page.locator('#observerSettings summary').click();await page.locator('#directorTimescale').uncheck();await page.locator('#observerSettings summary').click();
 assert.equal(await state.getAttribute('data-effective-rate'),'1');
 await page.locator('#protocolToggle').click();await page.locator('#protocolGroup').selectOption('Director');
 assert(await page.locator('#protocolRows').innerText().then(x=>x.includes('EVENT')&&x.includes('573')));
 assert.deepEqual(errors,[]);
 console.log('PASS',gl?'gl':'gpu','actual director follow/rewind, manual override, recorded spectator count, measured slow motion, inventory');
}finally{await browser.close()}
