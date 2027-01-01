import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const {REPLAY_POV,REPLAY_HLTV,REPLAY_ASSETS,REPLAY_URL,CHROMIUM,REPLAY_SCREENSHOTS='/tmp',BACKEND='webgpu'}=process.env;assert(REPLAY_POV&&REPLAY_HLTV&&REPLAY_ASSETS&&REPLAY_URL&&CHROMIUM);
const {initSync,Replay}=await import('../../src/browser/playback/pkg/cstrike_web.js');initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const errors=[];
const near=(a,b,tol=.003)=>{assert(a&&b&&a.length===b.length);a.forEach((v,i)=>assert(Math.abs(v-b[i])<tol,JSON.stringify({a,b,i,tol})));};
const get=p=>p.locator('#view3d').evaluate(v=>({time:+v.dataset.replayFrameTime,camera:JSON.parse(v.dataset.cameraPose||'null'),animation:v.dataset.viewAnimation}));
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:120000});
async function seek(p,t){await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);await wait(p,t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.03,t);}
async function open(file,time,slot){
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(REPLAY_ASSETS+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});});
 await p.goto(REPLAY_URL);await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},BACKEND);
 await p.locator('#demo').setInputFiles(file);await wait(p,()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled);
 if(slot)await p.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();
 await p.locator('#view3').click();await seek(p,time);
 assert.equal(await p.locator('#view3d').getAttribute('data-backend'),BACKEND);return p;
}
async function toggle(p,value,source){await p.locator('#observerSettings > summary').click();await p.locator('#cameraPunch').selectOption(value);if(source)await wait(p,s=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').punchSource===s,source);await p.locator('#observerSettings > summary').click();}
async function decode(file){const r=new Replay(await fs.readFile(file));while(!r.step(4096)){};return r;}
try{
 const r=await decode(REPLAY_POV);let p=await open(REPLAY_POV,4997.19189453125,null);
 await wait(p,()=>{const q=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return q.recorded&&q.gunOrigin&&q.gunAngles&&q.recordedPunch?.some(v=>Math.abs(v)>1.);});
 const on=await get(p),raw=JSON.parse(r.frame(on.time)).pov;
 assert.equal(raw.usercmd.buttons&1,1,'real recorded Attack action');assert(raw.slot===raw.cameraPlayer&&raw.health>0);assert.equal(on.camera.firstPersonPlayer,raw.slot);
 near(on.camera.angles,raw.angles);near(on.camera.origin,raw.origin);near(on.camera.gunOrigin,raw.gunOrigin);near(on.camera.recordedPunch,raw.refdefPunch);assert.equal(on.camera.removedPunch,null);
 const onPixels=await p.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-pov-on.png`});
 await toggle(p,'off','recordedClientAngles');const off=await get(p);
 assert.equal(off.time,on.time);near(off.camera.angles,raw.clientAngles);near(off.camera.removedPunch,raw.refdefPunch);
 near(off.camera.origin,raw.simulationOrigin.map((v,i)=>v+raw.viewHeight[i]+.03125));near(off.camera.gunOrigin,on.camera.gunOrigin);near(off.camera.gunAngles,on.camera.gunAngles);assert.equal(off.animation,on.animation);assert.equal(off.camera.firstPersonPlayer,on.camera.firstPersonPlayer);
 const offPixels=await p.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-pov-off.png`});assert.notDeepEqual(onPixels,offPixels);
 await toggle(p,'on','recordedRefdef');const restored=await get(p);near(restored.camera.angles,on.camera.angles);near(restored.camera.gunAngles,on.camera.gunAngles);assert.equal(restored.camera.removedPunch,null);
 const restoredPixels=await p.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-pov-restored.png`});assert.deepEqual(restoredPixels,onPixels,'restore exact original pixels');
 // Another real firing sample with both pitch and yaw components, plus rewind.
 await seek(p,5079.93896484375);const yawOn=await get(p),yaw=JSON.parse(r.frame(yawOn.time)).pov;assert(Math.abs(yaw.refdefPunch[0])>1&&Math.abs(yaw.refdefPunch[1])>.5);await toggle(p,'off','recordedClientAngles');const yawOff=await get(p);near(yawOff.camera.angles,yaw.clientAngles);
 await seek(p,4997.19189453125);const rewind=await get(p);near(rewind.camera.angles,off.camera.angles);near(rewind.camera.gunAngles,off.camera.gunAngles);
 await p.locator('#chase').click();await wait(p,()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').firstPersonPlayer===null);const chaseOff=await get(p);assert.equal(chaseOff.camera.removedPunch,null);await toggle(p,'on','none');const chaseOn=await get(p);near(chaseOn.camera.origin,chaseOff.camera.origin);near(chaseOn.camera.angles,chaseOff.camera.angles);
 console.log('PASS',BACKEND,'real POV attack/recoil pitch+yaw, camera/weapon identity, exact pixel restore, rewind, chase unchanged',{time:on.time,recorded:raw.angles,punch:raw.refdefPunch,off:off.camera.angles,yawPunch:yaw.refdefPunch});await p.close();r.free();
 p=await open(REPLAY_HLTV,114.82,6);await wait(p,()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').punchSource==='eventVisualEstimate');const hOn=await get(p);await toggle(p,'off','none');const hOff=await get(p);near(hOff.camera.angles,hOn.camera.angles.map((v,i)=>v-hOn.camera.punch[i]));assert.equal(hOff.camera.removedPunch,null);await toggle(p,'on','eventVisualEstimate');near((await get(p)).camera.angles,hOn.camera.angles);await p.close();console.log('PASS',BACKEND,'HLTV event-based estimate unchanged');
 if(process.env.REPLAY_REMOTE){
  const rr=await decode(process.env.REPLAY_REMOTE);p=await open(process.env.REPLAY_REMOTE,646.25,null);
  await wait(p,()=>{const q=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return q.recorded&&q.firstPersonPlayer===14;});
  const remoteOn=await get(p),rawRemote=JSON.parse(rr.frame(remoteOn.time)).pov;
  assert.equal(rawRemote.slot,3);assert.equal(rawRemote.cameraPlayer,14);assert.equal(rawRemote.observerMode,4);assert(!rawRemote.health);
  near(remoteOn.camera.angles,rawRemote.angles);assert.equal(remoteOn.camera.recordedPunch,null);
  await toggle(p,'off',null);await wait(p,()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').stableAim||JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').punchSource==='recordedRefdef');const remoteOff=await get(p);
  assert.equal(remoteOff.camera.firstPersonPlayer,14);assert.equal(remoteOff.camera.removedPunch,null);if(remoteOff.camera.punchSource==='recordedObserverModelAngles'){const m=JSON.parse(rr.frame(remoteOff.time)).players.find(a=>a.slot===14);const wrapped=((m.angles[0]+180)%360+360)%360-180;near(remoteOff.camera.angles,[Math.max(-89,Math.min(89,-3*wrapped)),m.angles[1],0]);}else{near(remoteOff.camera.angles,remoteOn.camera.angles);near(remoteOff.camera.origin,remoteOn.camera.origin);}
  await p.close();rr.free();console.log('PASS',BACKEND,'real remote spectator refdef and identity unchanged');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
