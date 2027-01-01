import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const backend=process.env.BACKEND||'webgpu';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const url=process.env.REPLAY_URL||'http://127.0.0.1:8782/';
const assets=process.env.REPLAY_ASSETS;
const recording=process.env.REPLAY_DEM;
const manifest=JSON.parse(await fs.readFile(path.join(assets,'manifest.json')));
initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const replay=new Replay(await fs.readFile(recording));while(!replay.step(256)){}
const meta=JSON.parse(replay.metadata()),examples={};
for(let t=meta.start;t<meta.end;t+=1){
 const frame=JSON.parse(replay.frame(t));
 for(const b of frame.entities)if(/models\/w_(backpack|c4)\.mdl/i.test(b.model)){
  // Locate real stored dropped and planted world entities, not fabricated
  // bomb markers. Prefer the grounded planted model on following packets.
  if(!examples[b.model])examples[b.model]={time:t,entity:b,positions:frame.players.map(p=>p.origin)};
 }
 if(Object.keys(examples).length===2)break;
}
replay.free();assert.equal(Object.keys(examples).length,2);
const args=backend==='webgl2'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-webgpu']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});
const errors=[];
async function setup(w=960,h=540){
 const page=await browser.newPage({viewport:{width:w,height:h}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{
  const key=r.request().url().slice(root.length);
  const bytes=key==='manifest.json'?Buffer.from(JSON.stringify(manifest)):await fs.readFile(path.join(assets,key)).catch(()=>null);
  return r.fulfill(bytes?{body:bytes,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});
 });return page;
}
try{
 const page=await setup();
 await page.route(url+'c4-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="960" height="540" style="width:960px;height:540px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.goto(url+'c4-test');
 await page.evaluate(async({examples,root,backend})=>{
  const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json());
  const bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,null,manifest,backend,'main');
  if(view.backend!==backend)throw Error('wrong backend '+view.backend);
  await view.loadModels([],Object.values(examples).map(e=>e.entity),()=>true);
  window.drawC4=async(name,origin,on,include=true)=>{
   const {entity,time}=examples[name],d=entity.origin.map((v,i)=>v-origin[i]);d[2]+=4;
   const angles=[Math.atan2(-d[2],Math.hypot(d[0],d[1]))*180/Math.PI,Math.atan2(d[1],d[0])*180/Math.PI,0];
   return view.render({time,players:[],entities:include?[entity]:[],effects:[],replayXray:on,directorCamera:{origin,angles,fov:60,source:'test'}},0,true);
  };
 },{examples,root,backend});
 const draw=async(name,origin,on,include=true)=>{
  const result=await page.evaluate(a=>window.drawC4(...a),[name,origin,on,include]);
  return {result,img:await page.locator('#canvas').screenshot()};
 };
 const diff=async(a,b)=>page.evaluate(async([a,b])=>{
  const read=async s=>{const img=new Image();img.src='data:image/png;base64,'+s;await img.decode();const c=new OffscreenCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0);return {w:img.width,h:img.height,data:ctx.getImageData(0,0,img.width,img.height).data};};
  const [x,y]=await Promise.all([read(a),read(b)]);let changed=0,amber=0;
  for(let i=0;i<x.data.length;i+=4){if(Math.abs(x.data[i]-y.data[i])+Math.abs(x.data[i+1]-y.data[i+1])+Math.abs(x.data[i+2]-y.data[i+2])>18){changed++;if(y.data[i]>y.data[i+2]+30&&y.data[i+1]>y.data[i+2]+12)amber++;}}
  return {changed,amber};
 },[a.img.toString('base64'),b.img.toString('base64')]);
 for(const [name,{entity,positions}] of Object.entries(examples)){
  const state=name.endsWith('backpack.mdl')?'dropped':'planted';
  const nearby=[[40,0,24],[-40,0,24],[0,40,24],[0,-40,24],[70,0,48],[-70,0,48],[0,70,48],[0,-70,48]].map(d=>entity.origin.map((v,i)=>v+d[i]));
  const eyes=positions.map(([x,y,z])=>[x,y,z+22]);
  let visible,hidden;
  for(const origin of [...nearby,...eyes]){
   if(visible&&nearby.includes(origin))continue;
   const off=await draw(name,origin,false);
   const on=await draw(name,origin,true);
   const empty=await draw(name,origin,false,false);
   assert.deepEqual(off.result.camera.xrayObjectives,[]);
   assert.deepEqual(on.result.camera.xrayObjectives,[{slot:entity.slot,model:name,state}]);
   assert.deepEqual(on.result.camera.xrayModels,[]);
   const d=await diff(off,on),base=await diff(empty,off);
   console.log({state,origin,d,base});
   if(d.changed<=8&&base.changed>30&&!visible)visible={origin,d,base};
   if(d.changed>10&&d.amber>6&&base.changed<=8&&!hidden){
    hidden={origin,d,base};
    const again=await draw(name,origin,false);
    assert.equal((await diff(off,again)).changed,0,'X-ray off restores ordinary render');
    if(process.env.REPLAY_SCREENSHOTS){await fs.writeFile(path.join(process.env.REPLAY_SCREENSHOTS,backend+'-'+state+'-off.png'),off.img);await fs.writeFile(path.join(process.env.REPLAY_SCREENSHOTS,backend+'-'+state+'-on.png'),on.img);}
   }
   if(visible&&hidden)break;
  }
  assert(visible,'expected unobstructed '+name+' remains normal');assert(hidden,'expected solid geometry hides '+name+' and X-ray reveals actual model');
  console.log('PASS isolated recorded '+state,backend,{visible,hidden});
 }
 await page.close();
 if(process.env.REPLAY_SKIP_APP)process.exitCode=0;
 else {
 // Exercise the real file picker, worker, ordinary frame selection, model
 // loading, X-ray UI, and both recorded states at their original timestamps.
 const app=await setup(1280,800);await app.goto(url);
 await app.locator('#demo').setInputFiles(recording);
 await app.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:150000});
 await app.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await app.locator('#view3').click();
 await app.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose!==undefined,null,{timeout:30000});
 for(const [name,{time,entity}] of Object.entries(examples)){
  await app.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},time+.12);
  while(await app.locator('#xrayToggle').getAttribute('data-mode')!=='full')await app.locator('#xrayToggle').click();
  await app.waitForFunction(({time,name})=>{const e=document.querySelector('#view3d'),p=JSON.parse(e.dataset.cameraPose||'null');return Math.abs(+e.dataset.replayFrameTime-(time+.12))<.2&&p?.xrayObjectives?.some(o=>o.model===name)},{time,name},{timeout:30000}).catch(async e=>{console.log('APP diagnostic',await app.evaluate(()=>({status:document.querySelector('#status').textContent,pose:document.querySelector('#view3d').dataset.cameraPose,frame:document.querySelector('#view3d').dataset.replayFrameTime,seek:document.querySelector('#seek').value,xray:document.querySelector('#xrayToggle').getAttribute('aria-pressed')})));throw e;});
  const pose=JSON.parse(await app.locator('#view3d').getAttribute('data-camera-pose'));
  assert(pose.xrayObjectives.some(e=>e.slot===entity.slot));await app.locator('#xrayToggle').click();
  await app.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null')?.xrayObjectives?.length===0);
  console.log('PASS actual demo UI',backend,{time,name,slot:entity.slot});
 }
 assert.deepEqual(errors,[]);await app.close();
 }
}finally{await browser.close();}
