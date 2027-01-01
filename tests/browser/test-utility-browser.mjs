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

 await page.locator('#seek').fill('161.7');await page.locator('#view3').click();
 await page.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').effectMarkers?.some(e=>e.kind==='smokeGrenade'),null,{timeout:60000});
 const marker=JSON.parse(await page.locator('#view3d').getAttribute('data-camera-pose')).effectMarkers.find(e=>e.kind==='smokeGrenade');
 assert.equal(marker.time,161.24783325195312);
 console.log('Recorded smoke marker',marker);
 const getPose=()=>page.locator('#view3d').getAttribute('data-camera-pose').then(JSON.parse);
 for(const slot of [1,2,3,4,5,6,7,8,9,10]){
   const btn=page.locator('.player[data-slot="'+slot+'"]:not([disabled])');if(!await btn.count())continue;
   await btn.click();await page.waitForTimeout(300);
   const p=await getPose();
   const v=marker.origin.map((x,i)=>x-p.origin[i]);const yaw=p.angles[1]*Math.PI/180,dist=Math.hypot(...v),dot=(Math.cos(yaw)*v[0]+Math.sin(yaw)*v[1])/Math.max(1,dist);
   console.log('smoke view',slot,dist,dot);
   if(dist<850&&dot>.45)await page.locator('#canvas3d').screenshot({path:out+'/replay-actual-smoke-'+slot+'-'+(gl?'gl':'gpu')+'.png'});
 }
 // All shortcut feedback stays in the view, including state and speed.
 const toast=page.locator('#shortcutToast');
 await page.keyboard.press('x');assert.equal(await toast.textContent(),'X-ray on');
 await page.keyboard.press('x');assert.equal(await toast.textContent(),'X-ray off');
 await page.keyboard.press('e');assert.equal(await toast.textContent(),'Speed 1.5×');
 await page.keyboard.press('q');assert.equal(await toast.textContent(),'Speed 1×');
 await page.keyboard.press('g');assert.equal(await toast.textContent(),'Grenade trails off');
 await page.keyboard.press('g');assert.equal(await toast.textContent(),'Grenade trails on');
 await page.keyboard.press('b');assert.equal(await toast.textContent(),'Radar off');
 await page.keyboard.press('b');assert.equal(await toast.textContent(),'Radar on');
 await page.keyboard.press('c');assert.equal(await toast.textContent(),'Chase camera');
 await page.keyboard.press('c');assert.equal(await toast.textContent(),'First-person camera');
 await page.keyboard.press('ArrowRight');assert.equal(await toast.textContent(),'+5 s');
 await page.waitForFunction(()=>document.querySelector('#shortcutToast').hidden);
 await page.locator('#seek').fill('112.65'); await page.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-112.65)<.15);
 let flashing=null;
 for(const t of [112.65,122.55,123.5,186.1,187.1,188.1]){
   await page.locator('#seek').fill(String(t));await page.waitForFunction(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.15,t);
   for(const slot of [1,2,3,4,5,6,7,8,9,10]){
     const btn=page.locator('.player[data-slot="'+slot+'"]:not([disabled])');if(!await btn.count())continue;
     await btn.click();await page.waitForTimeout(180);
     const p=await getPose();
     if(p.estimatedFlash?.alpha>50){flashing={time:t,slot,alpha:p.estimatedFlash.alpha};break;}
   }
   if(flashing)break;
 }
 assert(flashing,"no estimated flash at any recorded game event");
 console.log('Estimated flash',flashing);
 assert.equal(await page.locator('#hudAim').getAttribute('data-flash-source'),'estimated');assert.equal(await page.locator('#flashEstimate').isVisible(),true);
 await page.locator('#view3d').screenshot({path:out+'/replay-actual-flash-'+(gl?'gl':'gpu')+'.png'});
 await page.locator('#observerSettings summary').click();await page.locator('#flashMode').selectOption('recorded');
 await page.waitForFunction(()=>document.querySelector('#hudAim').dataset.flashAlpha===undefined&&document.querySelector('#flashEstimate').hidden);
 await page.locator('#flashMode').selectOption('estimated');await page.locator('#observerSettings summary').click(); await page.waitForFunction(()=>document.querySelector('#hudAim').dataset.flashSource==='estimated');
 await page.keyboard.press('f');await page.waitForFunction(()=>document.fullscreenElement&&document.querySelector('#shortcutToast').textContent==='Fullscreen on');assert(await toast.isVisible());await page.keyboard.press('f');await page.waitForFunction(()=>!document.fullscreenElement&&document.querySelector('#shortcutToast').textContent==='Fullscreen off');
 await page.setViewportSize({width:390,height:844});await page.keyboard.press('x');assert.equal(await toast.textContent(),'X-ray on');assert(await toast.isVisible());
 await page.screenshot({path:out+'/replay-mobile-shortcut-toast-'+(gl?'gl':'gpu')+'.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS',gl?'gl':'gpu','recorded utility visuals, flash fidelity toggle, shortcut notification');
}finally{await browser.close()}
