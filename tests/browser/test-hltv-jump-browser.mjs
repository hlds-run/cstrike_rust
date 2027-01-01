import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const {REPLAY_URL='http://127.0.0.1:8809/',REPLAY_DEM,REPLAY_ASSETS,CHROMIUM}=process.env;
assert.ok(REPLAY_DEM&&REPLAY_ASSETS);
const assetRoot='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
const errors=[];
try {
 const p=await browser.newPage({viewport:{width:1280,height:800}});
 p.on('pageerror',e=>errors.push(e.message));
 await p.route(assetRoot+'**',async r=>{
  const name=r.request().url().slice(assetRoot.length);
  const body=await fs.readFile(REPLAY_ASSETS+'/'+name).catch(()=>null);
  return r.fulfill(body?{body,contentType:name==='manifest.json'?'application/json':'application/octet-stream',headers:{'Access-Control-Allow-Origin':'*'}}:{status:404});
 });
 await p.goto(REPLAY_URL);
 await p.locator('#demo').setInputFiles(REPLAY_DEM);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:120000});
 const seek=async t=>{
  await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
  await p.waitForTimeout(300);
 };
 const pick=()=>p.locator('.player[data-slot="5"]:not([disabled])').click();
 const space=p.locator('#playerActions [data-action="Space"]');
 // Na'Vi vs FX de_dust2: two sampled ballistic arcs from slot 5.
 const initial=129.62;
 await seek(initial);await pick();await p.locator('#view2').click();
 await p.evaluate(()=>document.activeElement?.blur());await p.keyboard.press('k');
 await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='inferred',{},{timeout:20000});
 assert.equal(await space.textContent(),'Space');
 assert.match(await space.getAttribute('aria-label'),/not a recorded keypress/);
 assert.equal(await p.locator('#playerActions').getAttribute('data-source'),'estimated');
 await seek(129.97);
 await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='unknown');
 assert.equal(await space.textContent(),'');
 await seek(130.32);
 await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='inferred');
 await seek(initial);
 await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='inferred');
 // Return to the same paused time from a later position; must reproduce.
 assert.match(await space.getAttribute('title'),/recorded motion/);
 // Toggle while paused and seek to verify no stale state leaks.
 await p.evaluate(()=>document.activeElement?.blur());await p.keyboard.press('k');
 assert.equal(await p.locator('#playerActions').isVisible(),false);
 await p.keyboard.press('k');await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='inferred');
 // During continuous slow playback the same candidate should appear
 // without any manual seek, and disappear after the pulse expires.
 await seek(129.31);await p.locator('#speed').selectOption('.125');
 await p.locator('#play').click();
 await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='inferred',{},{timeout:20000});
 await p.waitForFunction(()=>document.querySelector('#playerActions [data-action="Space"]')?.dataset.state==='unknown',{},{timeout:20000});
 await p.locator('#play').click();await seek(initial);await p.locator('#speed').selectOption('1');
 // A second renderer is not needed for this HUD element, but ensure visual
 // state also persists in 3D and after resize.
 await p.locator('#view3').click();
 await p.waitForFunction(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.1,initial,{timeout:90000});
 await p.setViewportSize({width:390,height:844});
 assert.equal(await space.getAttribute('data-state'),'inferred');
 await p.screenshot({path:'/tmp/hl-jump-inferred-phone.png'});
 await p.setViewportSize({width:1280,height:800});
 await p.screenshot({path:'/tmp/hl-jump-inferred-desktop.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS actual HLTV jump cue and second bhop; paused rewind/seek, continuous slow playback, toggle, 2D/3D, mobile layout');
} finally {await browser.close();}
