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
  if(p==='manifest.json')b=manifest;else if(p==='maps/de_dust2.bsp')b=map;else if(p==='maps/de_dust2.wad')b=wad;
  else if(/^(gfx\/env\/des[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[pvw]_[a-z0-9_]+\.mdl|models\/(rshell|pshell|shell|shotgunshell)\.mdl|sprites\/[a-z0-9_]+\.spr|sound\/[a-z0-9_/.-]+\.wav)$/.test(p)){try{b=await fs.readFile(REPLAY_ASSETS+'/'+p)}catch{}}
  return r.fulfill(b?{body:b,headers:{'Access-Control-Allow-Origin':'*'},contentType:p==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await page.goto(process.env.REPLAY_URL||'http://127.0.0.1:8080/');
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.getByText('Stock map loaded; exact historical revision not guaranteed.').waitFor({timeout:90000});
 await page.locator('#seek').fill('1500');
 await page.waitForFunction(()=>document.querySelectorAll('.player').length===10);
 const keylabels=await page.locator('#rosterCT .slot').allTextContents();
 const tlabels=await page.locator('#rosterT .slot').allTextContents();
 assert.deepEqual(keylabels,['1','2','3','4','5']);assert.deepEqual(tlabels,['6','7','8','9','0']);
 await page.screenshot({path:out+'/replay-new-overview-'+(gl?'gl':'gpu')+'.png'});
 await page.locator('#view3').click();
 await page.waitForFunction(()=>Number(document.querySelector('#view3d').dataset.renderedModels)>8,{},{timeout:60000});
 assert.equal(await page.locator('#view3d').getAttribute('data-samples'),'4');
 assert.equal(await page.locator('#view3d').getAttribute('data-backend'),gl?'webgl2':'webgpu');
 await page.waitForFunction(()=>+document.querySelector('#radarCanvas').dataset.reliefFaces>100);
 assert.equal(await page.locator('#bsp').isVisible(),false);assert.equal(await page.locator('#wad').isVisible(),false);
 await page.keyboard.press('1');await page.waitForFunction(()=>document.querySelector('#rosterCT .player.selected .slot')?.textContent==='1');
 await page.keyboard.down('Tab');assert.equal(await page.locator('#scoreboard').isVisible(),true);assert.equal(await page.locator('#scoreboardRows tr').count(),10);await page.keyboard.up('Tab');assert.equal(await page.locator('#scoreboard').isVisible(),false);
 await page.keyboard.press('x');assert.equal(await page.locator('#xrayToggle').getAttribute('aria-pressed'),'true');
 await page.waitForFunction(()=>document.querySelector('#hudAim').dataset.xrayActors!==undefined);
 await page.keyboard.press('x');
 await page.locator('#seek').fill('179.1');await page.locator('.player[data-slot="5"]').click();await page.waitForFunction(()=>document.querySelector('#hudAim').dataset.aim==='scope'&&document.querySelector('#hudAim').dataset.scopeSprite==='vector',null,{timeout:60000});
 await page.locator('#view3d').screenshot({path:out+'/replay-new-scope-'+(gl?'gl':'gpu')+'.png'});
 await page.locator('#seek').fill('113');await page.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').effectMarkers?.some(e=>e.kind==='smoke'),null,{timeout:60000});
 console.log('actual smoke render',JSON.parse(await page.locator('#view3d').getAttribute('data-camera-pose')).effectMarkers);
 await page.locator('#seek').fill('1500');await page.locator('#rosterCT .player:not([disabled])').first().click();await page.waitForFunction(()=>+document.querySelector('#view3d').dataset.replayFrameTime>=1499.9);
 await page.setViewportSize({width:1920,height:1080});await page.locator('#fullscreen').click();await page.waitForFunction(()=>document.fullscreenElement&&document.querySelector('#view3d').dataset.renderWidth==='1920'&&document.querySelector('#view3d').dataset.renderHeight==='1080',null,{timeout:20000});
 await page.screenshot({path:out+'/replay-new-fullscreen-'+(gl?'gl':'gpu')+'.png'});
 await page.evaluate(()=>document.exitFullscreen());
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(500);await page.screenshot({path:out+'/replay-new-mobile-'+(gl?'gl':'gpu')+'.png'});
 console.log('PASS',gl?'gl':'gpu','10 keys, Tab, Xray, real smoke, scope sprite, MSAA, fullscreen, mobile');assert.deepEqual(errors,[]);
}finally{await browser.close()}
