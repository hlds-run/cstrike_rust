import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
const run=promisify(execFile), root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',assets=process.env.REPLAY_ASSETS;const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json'));const pending=new Map();const getAsset=async key=>{if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;const dest=path.join(assets,key);try{return await fs.readFile(dest)}catch{} if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());return pending.get(key);};
const backend=process.env.BACKEND||'webgpu',args=backend==='webgl2'?['--no-sandbox','--disable-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await p.addInitScript(()=>{const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==='render')window.lastRenderFrame=m.frame;return post.call(this,m,...a);};});
 await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(process.env.REPLAY_POV);await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:180000});
 await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 async function seek(t){await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);}
 const pose=()=>p.locator('#view3d').evaluate(e=>JSON.parse(e.dataset.cameraPose));
 const at=async t=>p.waitForFunction(t=>Math.abs(Number(document.querySelector('#view3d').dataset.replayFrameTime)-t)<.04,t,{timeout:120000});
 const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 const t=1207.117;await seek(t);await p.locator('#view3').click();await at(t);const first=await pose();assert.equal(first.firstPersonPlayer,1);assert.equal(first.recorded,true);
 let frame=await p.evaluate(()=>window.lastRenderFrame);const own=frame.players.find(x=>x.slot===1);assert.equal(own.positionSource,'recordedLocalSimulation');assert.deepEqual(own.origin,frame.pov.simulationOrigin);assert.deepEqual(own.packetOrigin,[0,0,0]);assert(dist(first.origin,own.origin)<24);
 // C cycles in-eye → chase → free. Chase must be next to the real owner
 // near the stairs, not next to map origin (the transformer).
 await p.keyboard.press('c');await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return document.querySelector('#viewer').dataset.cameraMode==='chase'&&c.firstPersonPlayer===null&&c.renderedPlayers?.includes(1);},null,{timeout:120000});const chase=await pose();assert(dist(chase.origin,own.origin)<100,JSON.stringify(chase.origin));
 await p.screenshot({path:'/tmp/pov-local-body-chase-'+backend+'.png'});
 await p.keyboard.press('c');await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.directorSource==='freeCamera'&&c.renderedPlayers?.includes(1);});
 const free=await pose();assert.deepEqual(free.origin,chase.origin);frame=await p.evaluate(()=>window.lastRenderFrame);assert.deepEqual(frame.players.find(x=>x.slot===1).origin,own.origin);
 await p.keyboard.press("Shift+I");assert.match(await p.locator("#shortcutToast").textContent(),/Set B/);assert.equal(await p.locator("#viewer").getAttribute("data-camera-mode"),"free");await p.locator("#reviewLoopPromptClear").click();
 // Look from a different recorded player's perspective. The owner's world
 // model remains at exactly the same recorded simulation position.
 const other=p.locator(".player:not([data-slot='1']):not([disabled])").first();const otherSlot=Number(await other.getAttribute('data-slot'));assert(otherSlot>1);
 await other.click();await p.waitForFunction(slot=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.firstPersonPlayer===slot&&c.renderedPlayers?.includes(1);},otherSlot);
 frame=await p.evaluate(()=>window.lastRenderFrame);assert.deepEqual(frame.players.find(x=>x.slot===1).origin,own.origin);
 // After death, the other camera's simulation origin must not move the
 // recorder; the real ClCorpse receipt has its independent position.
 await seek(1232);await p.locator(".player[data-slot='1']").click();await at(1232);await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').recordedCorpses?.some(x=>x.slot===1),null,{timeout:120000});const corpse=(await pose()).recordedCorpses.find(x=>x.slot===1);assert.deepEqual(corpse.origin,[-606.6640625,-883.3828125,-278.9765625]);frame=await p.evaluate(()=>window.lastRenderFrame);assert(!frame.players.some(x=>x.slot===1));
 await seek(t);await at(t);frame=await p.evaluate(()=>window.lastRenderFrame);assert.deepEqual(frame.players.find(x=>x.slot===1).origin,own.origin);assert.deepEqual(errors,[]);console.log('PASS',backend,'actual Train screenshot time, in-eye, chase, free, other player, corpse, rewind; local pose',own.origin);
}finally{await browser.close();}
