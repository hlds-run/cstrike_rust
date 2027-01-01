import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const backend=process.env.BACKEND||'webgpu',base=process.env.REPLAY_URL||'http://127.0.0.1:8805/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const assets=['/tmp/deploy-animation-assets','/tmp/radio-assets','/tmp/sky-render-fix/assets'];
const args=backend==='webgl2'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-webgpu']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/radio-chrome/chrome-headless-shell-linux64/chrome-headless-shell',args});
const errors=[];
async function open(file,time,slot){
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const name=r.request().url().slice(root.length);let body;for(const a of assets){body=await fs.readFile(a+'/'+name).catch(()=>null);if(body)break;}return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});});
 await p.goto(base);await p.locator('#demo').setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:240000});
 await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await seek(p,time);
 if(slot)await p.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();
 await p.locator('#view3').click();
 await p.waitForFunction(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.04,time,{timeout:60000});
 assert.equal(await p.locator('#view3d').getAttribute('data-backend'),backend);
 return p;
}
async function seek(p,t){await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);}
async function select(p,slot){await p.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();await p.waitForFunction(s=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null')?.firstPersonPlayer===s,slot,{timeout:30000});}
const get=p=>p.locator('#view3d').evaluate(v=>({time:+v.dataset.replayFrameTime,anim:JSON.parse(v.dataset.viewAnimation||'null'),camera:JSON.parse(v.dataset.cameraPose||'null'),source:v.dataset.viewAnimationSource}));
async function moment(p,t,seq,label,source='estimatedWeaponDeploy'){
 await seek(p,t);
 await p.waitForFunction(([t,seq,label,source])=>{const v=document.querySelector('#view3d'),c=JSON.parse(v.dataset.cameraPose||'null'),a=JSON.parse(v.dataset.viewAnimation||'null');return Math.abs(+v.dataset.replayFrameTime-t)<.025&&a?.sequence===seq&&v.dataset.viewAnimationSource===source&&(!label||c?.weaponDeploy?.label===label)&&a.frame>0;},[t,seq,label,source],{timeout:30000});
 return get(p);
}
async function normal(p,t,seq=null){
 await seek(p,t);
 await p.waitForFunction(([t,seq])=>{const v=document.querySelector('#view3d'),c=JSON.parse(v.dataset.cameraPose||'null'),a=JSON.parse(v.dataset.viewAnimation||'null');return Math.abs(+v.dataset.replayFrameTime-t)<.025&&c&&!c.weaponDeploy&&a&&(seq===null||a.sequence===seq);},[t,seq],{timeout:30000});
 return get(p);
}
try{
 let p=await open('/tmp/dust-radio.dem',91.15,5);
 const a=await moment(p,91.15,5,'draw'),b=await moment(p,91.4,5,'draw');
 assert(Math.abs(a.camera.weaponDeploy.time-91.0063705444336)<1e-6);assert(b.anim.frame>a.anim.frame);
 await p.locator('#canvas3d').screenshot({path:'/tmp/deploy-deagle-'+backend+'.png'});
 await normal(p,92.2);
 await moment(p,91.15,5,'draw');const rewind=await get(p);assert(Math.abs(rewind.anim.frame-a.anim.frame)<.001);
 await normal(p,93.2);await select(p,6);assert(!(await get(p)).camera.weaponDeploy);await select(p,5);assert(!(await get(p)).camera.weaponDeploy);
 await seek(p,94.15);await select(p,7);const knife=await moment(p,94.15,3,'draw');
 assert(Math.abs(knife.camera.weaponDeploy.time-94.02911376953125)<1e-6);assert(!knife.camera.knifeView);await p.locator('#canvas3d').screenshot({path:'/tmp/deploy-knife-'+backend+'.png'});
 await seek(p,133.6);await select(p,5);const ak=await moment(p,133.6,2,'draw');
 assert(Math.abs(ak.camera.weaponDeploy.time-133.41845703125)<1e-6);
 // Actual recorded fire before native one-second draw completes must win.
 const fire=await normal(p,134.0585,4);assert(fire.anim.event);assert(!fire.camera.weaponDeploy);
 await p.close();
 // Exact client recording: Deagle's cmd7 draw is recorded on the original
 // model switch; preserve native sequence/time/refdef, not estimated deploy.
 p=await open('/tmp/dust2-special-radio.dem',4973.72,null);
 const povA=await moment(p,4973.72,5,null,'recordedWeaponAnimation');
 const povB=await moment(p,4973.94,5,null,'recordedWeaponAnimation');
 assert(povA.camera.recorded&&povB.camera.recorded);assert(!povA.camera.weaponDeploy&&!povB.camera.weaponDeploy);assert(povB.anim.frame>povA.anim.frame);
 await p.locator('#canvas3d').screenshot({path:'/tmp/deploy-pov-recorded-'+backend+'.png'});await p.close();
 if(process.env.TRAIN==='1'){
  p=await open('/tmp/train-radio.dem',1347.975,1);
  const k=await moment(p,1347.975,3,'draw'),he=await moment(p,1348.16,3,'deploy');
  assert(Math.abs(k.camera.weaponDeploy.time-1347.9010009765625)<.001);
  assert(Math.abs(he.camera.weaponDeploy.time-1348.02099609375)<.001);
  await p.locator('#canvas3d').screenshot({path:'/tmp/deploy-train-he-'+backend+'.png'});await p.close();
 }
 assert.deepEqual(errors,[]);
 console.log('PASS',backend,{deagle:[a.anim.frame,b.anim.frame,rewind.anim.frame],knife:knife.anim,ak:ak.anim,fire:fire.anim,pov:[povA.anim.frame,povB.anim.frame],train:process.env.TRAIN==='1'});
}finally{await browser.close();}
