import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const backend=process.env.BACKEND||'webgpu',base=process.env.REPLAY_URL||'http://127.0.0.1:8806/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',web=process.env.REPLAY_WEB||'/tmp/replay59-build';
const {initSync,Replay}=await import(web+'/pkg/cstrike_web.js');initSync({module:await fs.readFile(web+'/pkg/cstrike_web_bg.wasm')});
const assets=['/tmp/deploy-animation-assets','/tmp/radio-assets','/tmp/sky-render-fix/assets'];
const args=backend==='webgl2'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-webgpu']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/radio-chrome/chrome-headless-shell-linux64/chrome-headless-shell',args});
const errors=[];
const near=(a,b,tol=.005)=>{assert(a&&b&&a.length===b.length);a.forEach((v,i)=>assert(Math.abs(v-b[i])<tol,JSON.stringify({a,b,i,tol})));};
const forward=([p,y])=>{p*=Math.PI/180;y*=Math.PI/180;return [Math.cos(p)*Math.cos(y),Math.cos(p)*Math.sin(y),-Math.sin(p)];};
const bob=(elapsed,velocity)=>{const cycle=Math.fround(.8),c=(elapsed%cycle)/cycle,b=Math.hypot(velocity[0],velocity[1])*.01;return Math.max(-7,Math.min(4,b*(.3+.7*Math.sin(c*2*Math.PI))));};
async function open(file,time,slot){
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const name=r.request().url().slice(root.length);let body;for(const a of assets){body=await fs.readFile(a+'/'+name).catch(()=>null);if(body)break;}return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});});
 await p.goto(base);await p.locator('#demo').setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:240000});
 await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await seek(p,time);
 if(slot)await p.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();
 await p.locator('#view3').click();
 await p.waitForFunction(t=>{const e=document.querySelector('#view3d'),c=JSON.parse(e.dataset.cameraPose||'null');return Math.abs(+e.dataset.replayFrameTime-t)<.03&&c?.gunOrigin&&c?.gunAngles;},time,{timeout:60000});
 assert.equal(await p.locator('#view3d').getAttribute('data-backend'),backend);
 return p;
}
async function seek(p,t){await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);}
async function at(p,t){await seek(p,t);await p.waitForFunction(t=>{const e=document.querySelector('#view3d'),c=JSON.parse(e.dataset.cameraPose||'null');return Math.abs(+e.dataset.replayFrameTime-t)<.025&&c?.gunOrigin&&c?.gunAngles;},t,{timeout:30000});return get(p);}
const get=p=>p.locator('#view3d').evaluate(v=>({time:+v.dataset.replayFrameTime,camera:JSON.parse(v.dataset.cameraPose||'null')}));
async function decoder(file){let r=new Replay(await fs.readFile(file));while(!r.step(256)){};return r;}
function verifyHltv(r,value,slot,enabled=true){
 const p=JSON.parse(r.frame(value.time)).players.find(a=>a.slot===slot),c=value.camera,g=p.gait;
 assert(g&&Number.isFinite(g.bobElapsed),'decoded finite continuous bob clock');
 const expected=enabled?bob(g.bobElapsed,g.viewVelocity):0;
 assert(Math.abs(c.bob-expected)<.004,JSON.stringify({phase:g.bobElapsed,v:g.viewVelocity,expected,actual:c.bob}));
 assert.equal(c.bobSource,enabled?'estimatedContinuousActor':'disabled');
 const input=[(-3*((p.angles[0]+180)%360+360)%360)+0,p.angles[1],p.angles[2]];
 // Match Rust wrap and pitch clamp.
 const pitch=((p.angles[0]+180)%360+360)%360-180;input[0]=Math.max(-89,Math.min(89,-3*pitch));
 const f=forward(input),eye=p.origin.slice();eye[2]+=p.hull===1?12:17;
 near(c.origin,eye.map((v,i)=>v+1/32+(i===2?expected:0)));
 near(c.gunOrigin,eye.map((v,i)=>v+.4*expected*f[i]+(i===2?expected-1:0)));
 near(c.gunAngles,[input[0]+.3*expected,input[1]-.5*expected,input[2]-expected]);
 near(c.angles,input.map((v,i)=>v+c.punch[i]));
 return {bob:c.bob,elapsed:g.bobElapsed,velocity:g.viewVelocity,punch:c.punch};
}
async function toggle(p,value,recorded=false){
 await p.locator('#observerSettings > summary').click();await p.locator('#weaponBob').selectOption(value);
 if(recorded){await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null')?.bobSource==='recordedRefdef');}
 else await p.waitForFunction(value=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null')?.bobSource===(value==='off'?'disabled':'estimatedContinuousActor'),value,{timeout:30000});
 await p.locator('#observerSettings > summary').click();
}
try{
 const dust='/tmp/dust-radio.dem';let r=await decoder(dust),p=await open(dust,133.6,5);
 assert.equal(await p.locator('#weaponBob').inputValue(),'off');verifyHltv(r,await get(p),5,false);await toggle(p,'on');
 const before=await at(p,133.6),a=verifyHltv(r,before,5);assert(Math.abs(a.bob)>.05);
 const fire=await at(p,134.0585),b=verifyHltv(r,fire,5);assert(Math.hypot(...b.punch)>.05);
 await toggle(p,'off');verifyHltv(r,await get(p),5,false);
 await toggle(p,'on');const restored=await get(p);verifyHltv(r,restored,5);near(restored.camera.gunAngles,fire.camera.gunAngles);
 const rewind=await at(p,133.6);verifyHltv(r,rewind,5);near(rewind.camera.gunOrigin,before.camera.gunOrigin);near(rewind.camera.gunAngles,before.camera.gunAngles);
 await p.locator('#canvas3d').screenshot({path:'/tmp/native-bob-dust-'+backend+'.png'});await p.close();r.free();
 // Actual recorded POV: exact eye/gun position and view angles survive; the
 // orientation estimate recovers the original offset, not a second bob.
 const pov='/tmp/dust2-special-radio.dem';r=await decoder(pov);p=await open(pov,4973.934863281484,null);
 const v=await at(p,4973.934863281484),raw=JSON.parse(r.frame(v.time)).pov,c=v.camera;assert(c.recorded);assert.equal(c.bob,0);assert.equal(c.bobSource,'recordedRefdef');
 near(c.origin,raw.origin);near(c.angles,raw.angles);near(c.gunOrigin,raw.gunOrigin);
 assert.equal(c.gunAngleSource,'recordedRefdefOrientationEstimate');assert(Math.abs(c.recordedBob)>1.5&&c.recordedBobResidual<.15);
 const pre=raw.angles.map((x,i)=>x-raw.refdefPunch[i]),basis=raw.cameraPlayer===raw.slot?raw.clientAngles:pre,f=forward(basis),delta=raw.gunOrigin.map((x,i)=>x-raw.origin[i]+1/32+(i===2?1:0)),measured=delta.reduce((a,x,i)=>a+x*f[i],0)/.4;
 assert(Math.abs(c.recordedBob-measured)<.004);
 near(c.gunAngles,[pre[0]-.25*raw.crosshairAngles[0]+.3*measured,pre[1]+raw.crosshairAngles[1]-.5*measured,basis[2]-measured]);
 await toggle(p,'off',true);const unchanged=await get(p);near(unchanged.camera.origin,c.origin);near(unchanged.camera.gunOrigin,c.gunOrigin);near(unchanged.camera.gunAngles,c.gunAngles);
 await p.locator('#canvas3d').screenshot({path:'/tmp/native-bob-pov-'+backend+'.png'});await p.close();r.free();
 let train=null;
 if(process.env.TRAIN==='1'){
  const file='/tmp/train-radio.dem';r=await decoder(file);p=await open(file,1347.5,1);
  await toggle(p,'on');train=verifyHltv(r,await at(p,1347.5),1);await p.locator('#canvas3d').screenshot({path:'/tmp/native-bob-train-'+backend+'.png'});await p.close();r.free();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS',backend,{dust:a,fire:b,pov:{measured:c.recordedBob,residual:c.recordedBobResidual,angles:c.gunAngles},train});
}finally{await browser.close();}
