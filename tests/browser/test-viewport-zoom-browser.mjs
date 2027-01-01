import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
const run=promisify(execFile), root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',assets=process.env.REPLAY_ASSETS,cache=process.env.REPLAY_CACHE||assets;
const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json')),pending=new Map();
async function getAsset(key){
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 for(const dir of [assets,cache])try{return await fs.readFile(path.join(dir,key));}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{const dest=path.join(cache,key);await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());
 return pending.get(key);
}
const gl=process.env.BACKEND==='gl',backend=gl?'webgl2':'webgpu';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage',...(gl?['--disable-webgpu']:['--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader'])]});
const errors=[];
async function open(file,time,slot,options={}){
 const p=await browser.newPage({viewport:{width:1440,height:900},...options});p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:150000});
 await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},time);
 if(slot)await p.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();
 await p.locator('#gpuBackend').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await p.locator('#view3').click();await p.waitForFunction(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.04,time,{timeout:90000});assert.equal(await p.locator('#view3d').getAttribute('data-backend'),backend);
 return p;
}
async function seek(p,time){await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},time);await p.waitForFunction(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.04,time,{timeout:60000});}
const pose=p=>p.locator('#view3d').evaluate(e=>JSON.parse(e.dataset.cameraPose));
const radar=p=>p.locator('#radarCanvas').evaluate(e=>[e.dataset.sectorFov,e.dataset.recordedFov,e.dataset.displayFov,e.dataset.sectorSource]);
const reticle=p=>p.locator('#hudAim').evaluate(e=>[e.dataset.aim,e.dataset.scopeSprite,e.toDataURL()]);
const current=p=>p.locator('#view3d').evaluate(e=>+e.dataset.viewportZoom);
const target=p=>p.locator('#view3d').evaluate(e=>+e.dataset.viewportZoomTarget);
async function waitZoom(p,check=()=>true){
 await p.waitForFunction(()=>{const e=document.querySelector('#view3d'),c=JSON.parse(e.dataset.cameraPose||'{}'),t=+e.dataset.viewportZoomTarget;return Number.isFinite(t)&&Math.abs(+e.dataset.viewportZoom-t)<.0001&&Math.abs(c.viewportZoom-t)<.001;},null,{timeout:30000});const camera=await pose(p);assert(check(camera.viewportZoom));return camera;
}
function near(a,b,epsilon=1e-4){assert(Math.abs(a-b)<epsilon,`${a} != ${b}`);}
function projectionZoom(c){return Math.tan(c.fov*Math.PI/360)/Math.tan(c.projectionFov*Math.PI/360);}
function verifyCamera(a,b,factor){assert.equal(b.fov,a.fov);assert.deepEqual(b.origin,a.origin);assert.deepEqual(b.angles,a.angles);assert.equal(b.firstPersonPlayer,a.firstPersonPlayer);near(projectionZoom(b),factor,.001);}
async function wheel(p,delta,ctrlKey=false,selector='#canvas3d'){return p.locator(selector).evaluate((el,e)=>{const event=new WheelEvent('wheel',{...e,bubbles:true,cancelable:true});el.dispatchEvent(event);return event.defaultPrevented;},{deltaY:delta,ctrlKey});}
async function capture(p,name){if(process.env.REPLAY_SCREENSHOTS)await p.screenshot({path:process.env.REPLAY_SCREENSHOTS+'/'+backend+'-'+name+'.png'});}
try{
 let p=await open(process.env.REPLAY_DEM,178.7,5);
 await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.fov===90&&c.gunOrigin&&c.firstPersonPlayer===5;},null,{timeout:60000});
 const base=await pose(p),time=await p.locator('#view3d').getAttribute('data-replay-frame-time'),rv=await radar(p),aim=await reticle(p);
 const before=await p.locator('#canvas3d').screenshot();
 // Unscoped stock AWP must not become scoped or hide its viewmodel just
 // because the observer magnifies. A real wheel over 3D must not scroll page.
 const box=await p.locator('#canvas3d').boundingBox();await p.mouse.move(box.x+box.width*.52,box.y+box.height*.38);
 const scroll=await p.evaluate(()=>window.scrollY);await p.mouse.wheel(0,-400);
 const zoom=await waitZoom(p,z=>z>2.5&&z<3);verifyCamera(base,zoom,zoom.viewportZoom);
 assert(zoom.gunOrigin,'unscoped sniper viewmodel pose is still rendered');assert.deepEqual(await reticle(p),aim);assert.deepEqual(await radar(p),rv);assert.equal(await p.locator('#view3d').getAttribute('data-replay-frame-time'),time);
 assert.equal(await p.evaluate(()=>window.scrollY),scroll);assert.equal(await p.locator('#canvas3d').evaluate(e=>getComputedStyle(e).transform),'none');assert.notDeepEqual(await p.locator('#canvas3d').screenshot(),before);await capture(p,'zoomed-unscoped-awp');
 // Radar/timeline wheel must remain independent of viewport magnification.
 const wanted=await target(p);await wheel(p,-220,false,'#radarCanvas');await wheel(p,-220,false,'#timelineViewport');near(await target(p),wanted,1e-4);
 // Trackpad pinch arrives as ctrl-wheel; max factor is bounded.
 assert(await wheel(p,-480,true));const max=await waitZoom(p,z=>z===6);verifyCamera(base,max,6);assert.deepEqual(await reticle(p),aim);
 await p.locator('[data-zoom-reset]').click();const reset=await waitZoom(p,z=>z===1);verifyCamera(base,reset,1);assert.deepEqual(await reticle(p),aim);
 await wheel(p,-180);await waitZoom(p,z=>z>1.3);
 await p.locator('#canvas3d').evaluate(el=>el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true})));await waitZoom(p,z=>z===1);
 // Exact recorded scope state stays on and its marks preserve their size
 // while the actual optical projection narrows, including a 10° AWP zoom.
 await seek(p,179.6);await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').fov===10&&document.querySelector('#hudAim').dataset.aim==='scope');
 const scope=await pose(p),scopeHud=await reticle(p),scopeRadar=await radar(p);
 assert.equal(scope.gunOrigin,null);await wheel(p,-480,true);const scoped=await waitZoom(p,z=>z===6);verifyCamera(scope,scoped,6);assert.equal(scoped.gunOrigin,null);assert.deepEqual(await reticle(p),scopeHud);assert.deepEqual(await radar(p),scopeRadar);await capture(p,'zoomed-recorded-scope');
 // New recording clears the virtual zoom. Same-page load exercises reset3d.
 await p.locator('#demo').setInputFiles(process.env.REPLAY_POV);await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled&&+document.querySelector('#view3d').dataset.viewportZoom===1,null,{timeout:150000});await p.close();
 console.log('PASS',backend,'actual HLTV unscoped/10° AWP, true FOV magnification, fixed optics/radar/clock, wheel/pinch/reset, separate timeline/radar, new DEM reset');
 // Actual POV aim-history projection must remain centered under zoom. The
 // source FOV remains 90° even when its presentation projection falls <44°.
 p=await open(process.env.REPLAY_POV,4974.084863281316,null);
 await p.locator('#observerSettings > summary').click();await p.locator('#aimHistoryToggle').check();await p.locator('#observerSettings > summary').click();
 await p.waitForFunction(()=>+document.querySelector('#hudAim').dataset.aimHistorySegments>1,null,{timeout:30000});
 const beforeAim=await p.locator('#hudAim').evaluate(e=>({head:JSON.parse(e.dataset.aimHistoryHead),size:[e.clientWidth,e.clientHeight],source:e.dataset.aimHistorySource}));
 const pov=await pose(p);assert.equal(pov.fov,90);const aimOriginal=await reticle(p);await p.locator('#xrayToggle').click();
 assert(await wheel(p,-480,true));const magnified=await waitZoom(p,z=>z===6);verifyCamera(pov,magnified,6);assert(magnified.projectionFov<44);assert.deepEqual(await reticle(p),aimOriginal);
 const history=await p.locator('#hudAim').evaluate(e=>({head:JSON.parse(e.dataset.aimHistoryHead),size:[e.clientWidth,e.clientHeight],source:e.dataset.aimHistorySource}));
 assert.equal(history.source,beforeAim.source);near(history.head[0],history.size[0]/2,.6);near(history.head[1],history.size[1]/2,.6);await capture(p,'zoomed-pov-history');
 await p.close();
 console.log('PASS',backend,'actual POV, projection-correct aim history and unchanged reticle');
 if(!gl){
  p=await open(process.env.REPLAY_POV,4974.084863281316,null,{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  assert(await p.locator('[data-zoom-increase]').isVisible());await p.locator('[data-zoom-increase]').tap();await waitZoom(p,z=>z>1.3);
  assert(await p.locator('[data-zoom-reset]').isVisible());await p.locator('[data-zoom-reset]').tap();await waitZoom(p,z=>z===1);await capture(p,'mobile');await p.close();console.log('PASS mobile 390×844 touch zoom buttons and reset');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
