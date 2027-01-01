import {chromium} from 'playwright'; import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;assert.ok(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
const manifest=await fs.readFile(REPLAY_CATALOG);
const gl=process.env.BACKEND==='webgl2';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
try {
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 page.on('pageerror',e=>console.log('PAGE ERROR',e.message));
 page.on('console',e=>{if(e.type()==='error'||e.type()==='warn')console.log(e.type(),e.text())});
 await page.route('**/stock-assets/v1/**',async r=>{const p=new URL(r.request().url()).pathname.split('/stock-assets/v1/')[1];let b;
 if(p==='manifest.json')b=manifest;
 else if(/^(gfx\/env\/des(?:ert)?[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[pvw]_[a-z0-9_]+\.mdl)$/.test(p)){try{b=await fs.readFile(REPLAY_ASSETS+'/'+p)}catch{}}
 return r.fulfill(b?{body:b,headers:{'Access-Control-Allow-Origin':'*'},contentType:p==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await page.goto(process.env.REPLAY_URL||'http://127.0.0.1:8080/');
 console.log('WEBGPU',await page.evaluate(()=>!!navigator.gpu),'WEBGL2',await page.evaluate(()=>!!document.createElement('canvas').getContext('webgl2')));
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.getByText('Custom map: add the exact BSP for a map background.').waitFor({timeout:60000});
 // Exercise the actual recorded camera and v_ model using a local BSP.
 // The caller must supply the matching map; if the recording has no CRC,
 // the historical map revision cannot be guaranteed.
 await page.locator('#bsp').setInputFiles(REPLAY_BSP);
 await page.getByText('Local BSP loaded.').waitFor({timeout:30000});
 await page.locator('#wad').setInputFiles(REPLAY_WAD);
 await page.locator('#seek').fill('5.9');
 await page.locator('#view3').click();
 await page.waitForFunction(()=>document.querySelector('#cameraInfo').textContent.includes('Recorded POV'),null,{timeout:60000});
 await page.waitForFunction(()=>{try{const p=JSON.parse(document.querySelector('#view3d').dataset.viewAnimation);return p?.sequence===14;}catch{return false;}},null,{timeout:60000});
 const time=Number(await page.locator('#view3d').getAttribute('data-replay-frame-time'));
 const actual=JSON.parse(await page.locator('#view3d').getAttribute('data-camera-pose'));
 const {initSync,Replay}=await import('../../src/browser/playback/pkg/cstrike_web.js');initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});const replay=new Replay(await fs.readFile(REPLAY_DEM));while(!replay.step(256)){};const expected=JSON.parse(replay.frame(time)).pov;
 assert.equal(actual.recorded,true);assert.deepEqual(actual.origin,expected.origin);assert.deepEqual(actual.angles,expected.angles);assert.equal(actual.fov,expected.fov);assert.deepEqual(actual.gunOrigin,expected.gunOrigin);
 console.log('POV exact camera and gun origin',time,actual,await page.locator('#view3d').getAttribute('data-view-animation'),'samples',await page.locator('#view3d').getAttribute('data-samples'));assert.equal(await page.locator('#view3d').getAttribute('data-samples'),'4');
 await page.locator('#canvas3d').screenshot({path:(process.env.REPLAY_SCREENSHOTS||'/tmp')+'/pov-crossfire-'+(gl?'gl':'gpu')+'.png'});
}finally{await browser.close()}
