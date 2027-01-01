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
try {
 const p=await open(process.env.REPLAY_DEM,178.7,5);
 await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.fov===90&&c.gunOrigin&&c.firstPersonPlayer===5;});
 const base=await pose(p),time=await p.locator('#view3d').getAttribute('data-replay-frame-time'),rv=await radar(p),aim=await reticle(p);
 const before=await p.locator('#canvas3d').screenshot();
 await p.locator('#observerSettings > summary').click();
 assert(await p.locator('#firstPersonFov').isVisible());
 async function useFov(fov,expected=fov) {
  if(fov===0)await p.locator('#firstPersonFovReset').click();else await p.locator('#firstPersonFov').evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},fov);
  await p.waitForFunction(expected=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').baseProjectionFov===expected,expected);
  return pose(p);
 }
 await p.locator('#firstPersonFov').focus();await p.keyboard.press('End');await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').baseProjectionFov===179);assert.equal((await pose(p)).projectionFov,179);
 await p.keyboard.press('Home');await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').baseProjectionFov===20);assert.equal((await pose(p)).projectionFov,20);
 const wide=await useFov(120);assert.equal(wide.fov,90);assert.equal(wide.projectionFov,120);assert.deepEqual(wide.origin,base.origin);assert.deepEqual(wide.angles,base.angles);assert(wide.gunOrigin);assert.deepEqual(await radar(p),rv);assert.deepEqual(await reticle(p),aim);assert.equal(await p.locator('#view3d').getAttribute('data-replay-frame-time'),time);
 assert.notDeepEqual(await p.locator('#canvas3d').screenshot(),before);
 const narrow=await useFov(60);assert.equal(narrow.fov,90);assert.equal(narrow.projectionFov,60);assert(narrow.gunOrigin);assert.deepEqual(await reticle(p),aim);
 await p.locator('#controlPanelClose').click();
 await wheel(p,-180);const zoom=await waitZoom(p,z=>z>1.3);
 near(Math.tan(60*Math.PI/360)/Math.tan(zoom.projectionFov*Math.PI/360),zoom.viewportZoom,.001);assert.equal(zoom.fov,90);
 await p.locator('[data-zoom-reset]').click();await waitZoom(p,z=>z===1);
 await seek(p,179.6);await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').fov===10&&document.querySelector('#hudAim').dataset.aim==='scope');
 const scope=await pose(p);assert.equal(scope.baseProjectionFov,10);assert.equal(scope.projectionFov,10);assert.equal(scope.gunOrigin,null);
 await seek(p,178.7);await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').baseProjectionFov===60);
 await p.keyboard.press('o');await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').directorSource==='freeCamera');const free=await pose(p);assert.equal(free.baseProjectionFov,free.fov);
 await p.keyboard.press('o');await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').baseProjectionFov===60);
 await p.locator('#observerSettings > summary').click();await useFov(0,90);assert.equal((await pose(p)).projectionFov,90);await p.locator('#controlPanelClose').click();
 assert.deepEqual(errors,[]);await p.close();console.log('PASS',backend,'actual HLTV unscoped FOV 60/120, recorded scope, wheel composition, free camera, reset, radar and reticle unchanged');
 if(process.env.REPLAY_KZ&&process.env.REPLAY_KZ_BSP){
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  mobile.on('pageerror',e=>errors.push(e.message));
  await mobile.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
  await mobile.goto(process.env.REPLAY_URL);await mobile.locator('#demo').setInputFiles(process.env.REPLAY_KZ);
  await mobile.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:150000});
  await mobile.locator('#bsp').setInputFiles(process.env.REPLAY_KZ_BSP);
  await mobile.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:90000});
  await mobile.locator('#gpuBackend').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
  await mobile.locator('#seek').evaluate(e=>{e.value=711.7;e.dispatchEvent(new Event('input',{bubbles:true}));});
  await mobile.locator('#view3').click();
  await mobile.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-711.7)<.05,null,{timeout:120000});
  const original=await pose(mobile);assert.equal(original.fov,90);assert(original.recorded);
  await mobile.locator('#mobileMore').click();await mobile.locator('#control-tab-settings').click();
  assert(await mobile.locator('#firstPersonFov').isVisible());
  await mobile.locator('#firstPersonFov').evaluate(e=>{e.value='110';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  await mobile.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').baseProjectionFov===110);
  const adjusted=await pose(mobile);assert.equal(adjusted.fov,90);assert.equal(adjusted.projectionFov,110);assert.deepEqual(adjusted.origin,original.origin);assert.deepEqual(adjusted.angles,original.angles);
  assert.equal(await mobile.evaluate(()=>localStorage.getItem('replay.firstPersonFov')),'110');
  await mobile.screenshot({path:'/tmp/fov-mobile-'+backend+'.png'});
  await mobile.reload();assert.equal(await mobile.locator('#firstPersonFov').inputValue(),'110');
  await mobile.close();assert.deepEqual(errors,[]);
  console.log('PASS',backend,'real KZ POV, 390×844 mobile control and persistent setting');
 }
} finally {await browser.close();}
