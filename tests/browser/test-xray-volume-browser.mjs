import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
const backend=process.env.BACKEND||'webgpu',url=process.env.REPLAY_URL||'http://127.0.0.1:8802/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',assets=process.env.REPLAY_ASSETS||'/tmp/xray-aim-assets',dem=process.env.REPLAY_DEM||'/tmp/auto-radar-test.dem';
initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});const replay=new Replay(await fs.readFile(dem));while(!replay.step(256)){}
const f=JSON.parse(replay.frame(161.7)),data={smoke:f.effects.find(e=>e.kind==='smokeGrenade'),player:f.players.find(p=>p.slot===10),geometry:JSON.parse(replay.frame(100)).players};replay.free();
const args=backend==='webgl2'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-webgpu']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/auto-radar-chrome/chrome-headless-shell-linux64/chrome-headless-shell',args});
const errors=[],manifest=JSON.parse(await fs.readFile(assets+'/manifest.json')),pending=new Map(),run=promisify(execFile);
const getAsset=async key=>{
 if(key==='manifest.json')return fs.readFile(assets+'/'+key);
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 const dest=path.join(assets,key);try{return await fs.readFile(dest)}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());return pending.get(key);
};
async function setup(w=830,h=530){
 const page=await browser.newPage({viewport:{width:w,height:h}});page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/Invalid (ShaderModule|RenderPipeline|CommandBuffer)|Error while parsing WGSL/.test(m.text()))errors.push(m.text())});
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await getAsset(name);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});});
 return page;
}
try{
 const page=await setup();
 await page.route(url.replace(/\/$/,'')+'/focus-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.goto(url.replace(/\/$/,'')+'/focus-test');
 const prepared=await page.evaluate(async({data,root,backend})=>{
  const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,null,manifest,backend,'main');
  if(view.backend!==backend)throw Error('wrong backend '+view.backend);
  const p={...data.player,angles:[0,90,0],weapon:null,health:100,team:"CT",fov:90};
  const actor={...p,slot:11,team:"TERRORIST",model:"leet",name:"Test actor",gaitsequence:0,sequence:0,frame:0,angles:[0,270,0],origin:[p.origin[0],1520,p.origin[2]]};
  const side={...actor,slot:12,origin:[p.origin[0]+62,1520,p.origin[2]]};
  const aim=(enabled,center=[.5,.5])=>({enabled,center,css:[800,500]});
  await view.loadModels([p,actor,side,...data.geometry],[],()=>true,[data.smoke]);
  // Use real recorded actor poses and smoke effect, deliberately place the
  // targets at known geometric positions in the stock map.
  window.drawSmoke=(kind,on,focus,center=[.5,.5],size)=>{
    const smoke={...data.smoke,origin:[p.origin[0],kind==='front'?1730:1470,data.smoke.origin[2]]};
    const players=kind==='side'?[p,side]:kind==='both'?[p,actor,side]:[p,actor];
    return view.render({time:smoke.time+1,players,effects:kind==='clear'?[]:[smoke],entities:[],replayBob:false,replayXray:on,replayXrayAim:aim(focus,center)},p.slot,false,size);
  };
  // Actual recorded spawn positions are separated by solid map geometry.
  // Aim the first-person camera at the target, preserving both recorded origins.
  const source=data.geometry.find(p=>p.slot===5),hidden=data.geometry.find(p=>p.slot===7);
  const d=hidden.origin.map((v,i)=>v-source.origin[i]);d[2]-=17;
  const observer={...source,weapon:null,health:100,team:'TERRORIST',fov:90,angles:[Math.atan2(d[2],Math.hypot(d[0],d[1]))*180/Math.PI/3,Math.atan2(d[1],d[0])*180/Math.PI,0]};
  const worldActor={...hidden,team:'CT',health:100,weapon:null};
  window.drawWorld=(on,focus,center=[.5,.5])=>view.render({time:100,players:[observer,worldActor],effects:[],entities:[],replayBob:false,replayXray:on,replayXrayAim:aim(focus,center)},observer.slot,false);
  return {backend:view.backend};
 },{data,root,backend});
 assert.equal(prepared.backend,backend);
 async function draw(method,args){
  const result=await page.evaluate(([method,args])=>window[method](...args),[method,args]);const img=await page.locator('#canvas').screenshot();return {result,img};
 }
 async function stats(a,b,region=null){
  return page.evaluate(async({a,b,region})=>{
   const read=async s=>{const i=new Image();i.src='data:image/png;base64,'+s;await i.decode();const c=new OffscreenCanvas(i.width,i.height),ctx=c.getContext('2d');ctx.drawImage(i,0,0);return {w:i.width,h:i.height,data:ctx.getImageData(0,0,i.width,i.height).data};};
   const [x,y]=await Promise.all([read(a),read(b)]);let changed=0,delta=0,area=0;
   const lo=region?.min||[0,0],hi=region?.max||[1,1];
   for(let j=Math.floor(lo[1]*x.h);j<Math.ceil(hi[1]*x.h);j++)for(let i=Math.floor(lo[0]*x.w);i<Math.ceil(hi[0]*x.w);i++){
    const at=(j*x.w+i)*4,d=Math.abs(x.data[at]-y.data[at])+Math.abs(x.data[at+1]-y.data[at+1])+Math.abs(x.data[at+2]-y.data[at+2]);changed+=d>20;delta+=d;area++;
   }return{changed,delta,area};
  },{a:a.img.toString('base64'),b:b.img.toString('base64'),region});
 }
 const actor=(r,id)=>r.result.camera.actors.find(x=>x.slot===id);
 const clearOff=await draw('drawSmoke',['clear',false,false]),clearOn=await draw('drawSmoke',['clear',true,true]);
 assert(actor(clearOn,11).aimFocus>.95);assert.equal(actor(clearOn,11).occluded,false);
 const clear=await stats(clearOff,clearOn);assert(clear.changed<=8,'visible actor unchanged '+JSON.stringify(clear));
 const frontOff=await draw('drawSmoke',['front',false,false]),frontOn=await draw('drawSmoke',['front',true,true]);
 const front=await stats(frontOff,frontOn);assert(front.changed<=8,'actor in front of smoke unchanged '+JSON.stringify(front));
 const baseSmokeOff=await draw('drawSmoke',['both',false,false]),baseSmoke=await draw('drawSmoke',['both',true,false]),focusSmoke=await draw('drawSmoke',['both',true,true]);
 assert(actor(focusSmoke,11).aimFocus>.95);assert.equal(actor(focusSmoke,12).aimFocus,0);
 assert(focusSmoke.result.camera.smokeOccluders>0);
 const closeBounds=actor(baseSmoke,11),volume=await stats(baseSmokeOff,baseSmoke,closeBounds);
 assert(volume.changed>2000,'near model has volume without aim focus '+JSON.stringify(volume));
 const shade=await page.evaluate(async({on,off,bounds})=>{
  const load=async s=>{const im=new Image();im.src='data:image/png;base64,'+s;await im.decode();const c=new OffscreenCanvas(im.width,im.height),ctx=c.getContext('2d');ctx.drawImage(im,0,0);return {w:c.width,h:c.height,data:ctx.getImageData(0,0,c.width,c.height).data};};
  const [a,b]=await Promise.all([load(on),load(off)]);let bins=new Set(),interior=0,brightRim=0,darkRim=0;
  for(let y=Math.max(2,Math.ceil(bounds.min[1]*a.h));y<Math.min(a.h-2,Math.floor(bounds.max[1]*a.h));y++)for(let x=Math.max(2,Math.ceil(bounds.min[0]*a.w));x<Math.min(a.w-2,Math.floor(bounds.max[0]*a.w));x++){
   const k=(y*a.w+x)*4,delta=(i)=>Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2]);
   if([k,k-8,k+8,k-a.w*8,k+a.w*8].every(i=>delta(i)>20)){interior++;bins.add(Math.floor((a.data[k]-b.data[k])/8));}
   if(delta(k)>20&&a.data[k]>200&&a.data[k+1]>150&&a.data[k+2]<160&&a.data[k]-a.data[k+2]>45)brightRim++;
   if(b.data[k]-a.data[k]>35&&b.data[k+1]-a.data[k+1]>35&&b.data[k+2]-a.data[k+2]>35)darkRim++;
  }return {interior,shadeBins:bins.size,brightRim,darkRim};
 },{on:baseSmoke.img.toString('base64'),off:baseSmokeOff.img.toString('base64'),bounds:closeBounds});
 assert(shade.interior>1000&&shade.shadeBins>=5,'lit inner model surfaces, not just outer glow '+JSON.stringify(shade));
 assert(shade.brightRim>100&&shade.brightRim<shade.interior*.3,'bright thin silhouette rim, not a flat flood fill '+JSON.stringify(shade));
 assert(shade.darkRim>100&&shade.darkRim<shade.interior*.3,'thin dark contrast ring against smoke '+JSON.stringify(shade));
 const smoke=await stats(baseSmoke,focusSmoke,actor(focusSmoke,11));
 assert(smoke.changed>150,'focused smoke-hidden interior fill '+JSON.stringify(smoke));
 const side=await stats(baseSmoke,focusSmoke,actor(focusSmoke,12));
 assert(side.changed<=8,'nonfocused side actor changed '+JSON.stringify(side));
 const shifted=await draw('drawSmoke',['both',true,true,[.04,.04]]);
 assert.equal(actor(shifted,11).aimFocus,0);assert.equal((await stats(baseSmoke,shifted)).changed,0);
 const offSide=await draw('drawSmoke',['side',true,true]);assert.equal(actor(offSide,12).aimFocus,0);
 const worldOff=await draw('drawWorld',[false,false]),worldBase=await draw('drawWorld',[true,false]),worldFocus=await draw('drawWorld',[true,true]);
 assert.equal(actor(worldFocus,7).occluded,true);assert(actor(worldFocus,7).aimFocus>.95);
 const world=await stats(worldBase,worldFocus,actor(worldFocus,7));
 const distant=actor(worldBase,7),far=await stats(worldOff,worldBase,distant);
 assert(distant.max[1]-distant.min[1]<0.045,'far model below volume LOD');
 assert(far.changed>0&&far.changed<far.area,'far actor remains lightweight glow '+JSON.stringify(far));
 assert(world.changed>=3,'focused wall-hidden model interior fill '+JSON.stringify(world));
 await fs.writeFile('/tmp/xray-focus-smoke-'+backend+'.png',focusSmoke.img);
 await fs.writeFile('/tmp/xray-focus-smoke-normal-'+backend+'.png',baseSmoke.img);
 await fs.writeFile('/tmp/xray-focus-world-'+backend+'.png',worldFocus.img);
 const bounds=actor(focusSmoke,11),near=[bounds.max[0]+16/800,(bounds.min[1]+bounds.max[1])/2];
 assert(near[0]<1);
 const half1=await page.evaluate(a=>window.drawSmoke('both',true,true,a,{width:800,height:500}),near);
 const half2=await page.evaluate(a=>window.drawSmoke('both',true,true,a,{width:1600,height:1000}),near);
 const focus1=half1.camera.actors.find(x=>x.slot===11).aimFocus,focus2=half2.camera.actors.find(x=>x.slot===11).aimFocus;
 assert(Math.abs(focus1-.5)<.004&&Math.abs(focus1-focus2)<.004,'DPR-independent CSS focus '+JSON.stringify([focus1,focus2]));
 await page.close();

 // Real user entry point: load the actual DEM, enable X-ray, and verify
 // the renderer and nickname pass share the same CSS-center bounds criterion.
 const app=await setup(1440,900);
 await app.goto(url);
 await app.locator('#demo').setInputFiles(dem);
 await app.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:120000});
 await app.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await app.locator('#seek').evaluate(e=>{e.step='any';e.value=100;e.dispatchEvent(new Event('input',{bubbles:true}));});
 await app.locator('.player[data-slot="5"]:not([disabled])').click();
 await app.locator('#view3').click();
 await app.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-100)<.04,null,{timeout:60000});
 await app.locator('#xrayToggle').click();await app.locator('#xrayToggle').click();
 await app.waitForFunction(()=>{const e=document.querySelector('#view3d'),p=JSON.parse(e.dataset.cameraPose||'null');return p?.xrayModels?.length;},null,{timeout:60000});
 const readState=()=>app.evaluate(()=>{const h=document.querySelector('#hudAim'),p=JSON.parse(document.querySelector('#view3d').dataset.cameraPose);return {actors:p.actors,css:[h.clientWidth,h.clientHeight],center:[Math.floor(h.width/2)/h.width,Math.floor(h.height/2)/h.height]};});
 let state=await readState();
 for(const slot of [6,7,9,10,5]){if(state.actors.length)break;const button=app.locator('.player[data-slot="'+slot+'"]:not([disabled])');if(!await button.count())continue;await button.click();await app.waitForFunction(slot=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null')?.firstPersonPlayer===slot,slot,{timeout:30000});state=await readState();}
 assert(state.actors.length>0,'actual uploaded demo must have at least one projected actor');
 for(const a of state.actors){const dx=Math.max(a.min[0]-state.center[0],state.center[0]-a.max[0],0)*state.css[0],dy=Math.max(a.min[1]-state.center[1],state.center[1]-a.max[1],0)*state.css[1],t=Math.min(1,Math.hypot(dx,dy)/32);assert(Math.abs(a.aimFocus-(1-t*t*(3-2*t)))<.003);}
 assert.deepEqual(errors,[]);
 console.log('PASS',backend,{clear,front,volume,shade,far,smoke,side,world,realAppActors:state.actors.length,dprFocus:[focus1,focus2]});
}finally{await browser.close();}
