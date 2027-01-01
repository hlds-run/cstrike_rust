import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
const run=promisify(execFile), root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',assets=process.env.REPLAY_ASSETS;const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json'));const pending=new Map();const getAsset=async key=>{if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;const dest=path.join(assets,key);try{return await fs.readFile(dest)}catch{} if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());return pending.get(key);};
const backend=process.env.BACKEND||'webgpu',args=backend==='webgl2'?['--no-sandbox','--disable-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await p.addInitScript(()=>{const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==='render')window.lastRenderFrame=m.frame;return post.call(this,m,...a);};});
 await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(process.env.REPLAY_DEM);await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:180000});
 await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 async function seek(t){await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);}
 const pose=()=>p.locator('#view3d').evaluate(e=>JSON.parse(e.dataset.cameraPose));
 const at=async t=>p.waitForFunction(t=>Math.abs(Number(document.querySelector('#view3d').dataset.replayFrameTime)-t)<.04,t,{timeout:120000});
 const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 // The exact Train HLTV replay and screenshot moment.
 const t=2397.079986328125,peak=t+.25,slot=11;
 await seek(t);await p.locator('.player[data-slot="11"]').click();await p.locator('#view3').click();await at(t);
 const waitPose=async(expected,stable)=>p.waitForFunction(({expected,stable})=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null');return c?.bobSource===expected&&c.stableAim===stable&&c.gunOrigin;},{expected,stable},{timeout:120000});
 const near=(a,b,tol=.006)=>{assert(a&&b&&a.length===b.length);a.forEach((v,i)=>assert(Math.abs(v-b[i])<tol,JSON.stringify({a,b,i,tol})));};
 const actor=async()=>{const f=await p.evaluate(()=>window.lastRenderFrame);return f.players.find(e=>e.slot===slot);};
 function base(a){return a.origin.map((v,i)=>v+(i===2?(a.hull===1?12:17):0));}
 const forward=([pitch,yaw])=>{pitch*=Math.PI/180;yaw*=Math.PI/180;return [Math.cos(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.sin(yaw),-Math.sin(pitch)];};
 const input=a=>[Math.max(-89,Math.min(89,-3*(((a.angles[0]+180)%360+360)%360-180))),a.angles[1],a.angles[2]];
 const diff=(a,b)=>a.map((v,i)=>v-b[i]);
 async function verify(enabled,stable){
  const c=await pose(),a=await actor(),b=base(a),f=forward(input(a));
  assert.equal(c.firstPersonPlayer,slot);assert.equal(c.recorded,false);assert.equal(c.bobSource,enabled?'estimatedContinuousActor':'disabled');
  const g=a.gait,cycle=Math.fround(.8),phase=(g.bobElapsed%cycle)/cycle;
  const expected=enabled?Math.max(-7,Math.min(4,Math.hypot(...g.viewVelocity.slice(0,2))*.01*(.3+.7*Math.sin(phase*2*Math.PI)))):0;
  assert(Math.abs(c.bob-expected)<.004);
  const cameraBob=stable?0:expected;
  near(c.origin,b.map((v,i)=>v+1/32+(i===2?cameraBob:0)));
  near(c.gunOrigin,b.map((v,i)=>v+.4*expected*f[i]+(i===2?cameraBob-1:0)));
  near(c.gunAngles,input(a).map((v,i)=>v+[.3,-.5,-1][i]*expected));
  return c;
 }
 async function setBob(value){await p.locator('#weaponBob').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},value);}
 async function setNoRecoil(value){await p.locator('#noRecoil').evaluate((e,v)=>{e.checked=v;e.dispatchEvent(new Event('change',{bubbles:true}));},value);}
 assert.equal(await p.locator('#weaponBob').inputValue(),'off');await waitPose('disabled',false);await verify(false,false);
 await seek(peak);await at(peak);await verify(false,false);
 await setBob('on');await waitPose('estimatedContinuousActor',false);
 const normal=await verify(true,false);assert(Math.abs(normal.bob)>.5,'actual walking bob');
 await setNoRecoil(true);await waitPose('estimatedContinuousActor',true);
 const stable=await verify(true,true);
 near(diff(normal.gunOrigin,normal.origin),diff(stable.gunOrigin,stable.origin));
 assert(Math.abs(normal.origin[2]-stable.origin[2]-normal.bob)<.005);
 await setBob('off');await waitPose('disabled',true);const disabled=await verify(false,true);
 await p.screenshot({path:'/tmp/bob-stable-train-'+backend+'.png'});
 await seek(t);await at(t);await verify(false,true);
 await seek(peak);await at(peak);const later=await verify(false,true);near(later.gunOrigin,disabled.gunOrigin);near(later.gunAngles,disabled.gunAngles);
 assert.deepEqual(errors,[]);console.log('PASS',backend,'actual Train 30:00 default off, explicit stock bob, No Recoil common vertical motion, rewind',{bob:normal.bob,normalOffset:diff(normal.gunOrigin,normal.origin),stableOffset:diff(stable.gunOrigin,stable.origin),disabledBob:disabled.bob});
}finally{await browser.close();}
