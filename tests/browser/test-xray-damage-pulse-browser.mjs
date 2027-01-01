import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const backend=process.env.BACKEND||'webgpu',url=process.env.REPLAY_URL??'http://127.0.0.1:8799/',root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/",assets=process.env.REPLAY_ASSETS;
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});const replay=new Replay(await fs.readFile(process.env.REPLAY_DEM));while(!replay.step(256)){}
const f=JSON.parse(replay.frame(161.7)),data={smoke:f.effects.find(e=>e.kind==='smokeGrenade'),player:f.players.find(p=>p.slot===10)};replay.free();
const args=backend==='webgl2'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-webgpu']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});const errors=[];
try{
 const page=await browser.newPage({viewport:{width:960,height:540}});page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(assets+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});});
 await page.route(url+'pulse-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="960" height="540" style="width:960px;height:540px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.goto(url+'pulse-test');
 const prepared=await page.evaluate(async({data,root,backend,thread})=>{
  const api=await import('../../src/browser/render/view3d.js'),hud=await import('../../src/browser/hud/replay-hud.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,'des',manifest,backend,thread);
  const p={...data.player,angles:[0,90,0],weapon:null,health:100,team:"CT",fov:90};
  const actor={...p,slot:11,team:"TERRORIST",model:"leet",name:"Test actor",gaitsequence:0,sequence:0,frame:0,angles:[0,270,0],origin:[p.origin[0],1520,p.origin[2]],flags:0,solid:2,health:60};
  await view.loadModels([p,actor],[],()=>true,[data.smoke]);
  const aim={enabled:false,center:[.5,.5],css:[960,540]};
  const tl=new hud.HudTimeline([{time:0,kind:'health',slot:11,health:100},{time:1,kind:'health',slot:11,health:60},{time:2,kind:'health',slot:11,health:20}]);
  window.drawSmoke=(kind,on,t)=>{
    const smoke={...data.smoke,origin:[p.origin[0],kind==='front'?1730:1470,data.smoke.origin[2]]};
    const state=tl.at(t),actors=[p,{...actor,health:state.health[11]}],damage=hud.xrayDamagePulses(state,actors,t);
    return view.render({time:smoke.time+1,players:actors,effects:kind==='clear'?[]:[smoke],entities:[],replayBob:false,replayXray:on,replayXrayAim:aim,replayXrayDamage:damage},p.slot,false);
  };
  return {backend:view.backend,thread:view.thread};
 },{data,root,backend,thread:process.env.THREAD||'main'});
 assert.equal(prepared.backend,backend);
 async function draw(args){await page.evaluate(args=>window.drawSmoke(...args),args);await page.waitForTimeout(100);return await page.locator('#canvas').screenshot();}
 async function stats(a,b){
  return page.evaluate(async({a,b})=>{
   const read=async s=>{const i=new Image();i.src='data:image/png;base64,'+s;await i.decode();const c=new OffscreenCanvas(i.width,i.height),ctx=c.getContext('2d');ctx.drawImage(i,0,0);return {w:i.width,h:i.height,data:ctx.getImageData(0,0,i.width,i.height).data};};
   const [x,y]=await Promise.all([read(a),read(b)]);let changed=0,red=0;
   for(let j=0;j<y.h;j++)for(let i=0;i<y.w;i++){const at=(j*y.w+i)*4,d=Math.abs(x.data[at]-y.data[at])+Math.abs(x.data[at+1]-y.data[at+1])+Math.abs(x.data[at+2]-y.data[at+2]);changed+=d>20;if(d>20&&y.data[at]>y.data[at+1]+20&&y.data[at]>y.data[at+2]+20)red++;}
   return{changed,red};
  },{a:a.toString('base64'),b:b.toString('base64')});
 }
 const clearOff=await draw(['clear',false,1]),clearOn=await draw(['clear',true,1]);
 assert((await stats(clearOff,clearOn)).changed<=8,'visible actor unchanged');
 const none=await draw(['both',true,3]),off=await draw(['both',false,3]);
 assert((await stats(off,none)).changed>100,'normal hidden glow preserved');
 const peak=await draw(['both',true,1]),mid=await draw(['both',true,1.42]),settled=await draw(['both',true,1.75]),rewind=await draw(['both',true,1]);
 const renewed=await draw(['both',true,2]);
 const full=await stats(none,peak),decay=await stats(none,mid);
 // Compare the exact same posed pixels to the neutral post-pulse frame.
 // The red region keeps its upper boundary while its contrast fades.
 const shape=await page.evaluate(async({base,peak,mid,renewed})=>{
  const load=async s=>{const im=new Image();im.src='data:image/png;base64,'+s;await im.decode();const c=new OffscreenCanvas(im.width,im.height),ctx=c.getContext('2d');ctx.drawImage(im,0,0);return {w:c.width,h:c.height,data:ctx.getImageData(0,0,c.width,c.height).data};};
  const [a,b,c,d]=await Promise.all([load(base),load(peak),load(mid),load(renewed)]);
  const diff=(p,q,i)=>Math.abs(p.data[i]-q.data[i])+Math.abs(p.data[i+1]-q.data[i+1])+Math.abs(p.data[i+2]-q.data[i+2]);
  let peakTop=a.h,midTop=a.h,renewTop=a.h,peakN=0,midN=0,renewN=0,peakSum=0,midSum=0;
  for(let i=0;i<a.data.length;i+=4){const y=Math.floor(i/4/a.w),dp=diff(a,b,i),dm=diff(a,c,i),dr=diff(a,d,i);
   if(dp>12){peakN++;peakTop=Math.min(peakTop,y);peakSum+=dp;midSum+=dm;}
   if(dm>6){midN++;midTop=Math.min(midTop,y);}
   if(dr>12){renewN++;renewTop=Math.min(renewTop,y);}
  }return {peakTop,midTop,renewTop,peakN,midN,renewN,peakSum,midSum};
 },Object.fromEntries(Object.entries({base:none,peak,mid,renewed}).map(([k,v])=>[k,v.toString('base64')])));
 assert(shape.peakN>100&&shape.midN>shape.peakN*.88&&Math.abs(shape.peakTop-shape.midTop)<=2,'fade keeps red height '+JSON.stringify(shape));
 assert(shape.midSum<shape.peakSum*.75&&shape.midSum>shape.peakSum*.2,'red opacity fades '+JSON.stringify(shape));
 assert(shape.renewTop<shape.peakTop-15&&shape.renewN>shape.peakN*1.35,'next hit increases red height '+JSON.stringify(shape));
 assert.equal((await stats(none,settled)).changed,0,'after .75s only original team glow remains');
 assert.equal((await stats(rewind,peak)).changed,0,'rewind restores exact pulse');
 console.log('PASS fixed height, opacity decay and new hit',shape);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({backend,thread:prepared.thread,full,decay,settled:await stats(none,settled),glow:await stats(off,none)}));
}finally{await browser.close();}
