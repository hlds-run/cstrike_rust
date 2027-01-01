import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const backend=process.env.BACKEND||'webgpu',url=process.env.REPLAY_URL??'http://127.0.0.1:8799/',root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/",assets="/tmp/xray-health/assets";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});const replay=new Replay(await fs.readFile("/tmp/dust-radio.dem"));while(!replay.step(256)){}
const f=JSON.parse(replay.frame(161.7)),data={smoke:f.effects.find(e=>e.kind==='smokeGrenade'),player:f.players.find(p=>p.slot===10),geometry:JSON.parse(replay.frame(100)).players};replay.free();
const args=backend==='webgl2'?['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-webgpu']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});const errors=[];
async function setup(w=960,h=540){
 const page=await browser.newPage({viewport:{width:w,height:h}});page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(assets+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});});
 return page;
}
try{
 const page=await setup();
 await page.route(url+'focus-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="960" height="540" style="width:960px;height:540px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.goto(url+'focus-test');
 const prepared=await page.evaluate(async({data,root,backend})=>{
  const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,'des',manifest,backend,'main');
  if(view.backend!==backend)throw Error('wrong backend '+view.backend);
  const p={...data.player,angles:[0,90,0],weapon:null,health:100,team:"CT",fov:90};
  const actor={...p,slot:11,team:"TERRORIST",model:"leet",name:"Test actor",gaitsequence:0,sequence:0,frame:0,angles:[0,270,0],origin:[p.origin[0],1520,p.origin[2]],flags:0,solid:2};
  await view.loadModels([p,actor,...data.geometry],[],()=>true,[data.smoke]);
  const aim=(enabled)=>({enabled,center:[.5,.5],css:[960,540]});
  window.drawSmoke=(kind,on,hp,focus=false,team="TERRORIST")=>{
    const smoke={...data.smoke,origin:[p.origin[0],kind==='front'?1730:1470,data.smoke.origin[2]]};
    return view.render({time:smoke.time+1,players:[p,{...actor,health:hp,team}],effects:kind==='clear'?[]:[smoke],entities:[],replayBob:false,replayXray:on,replayXrayAim:aim(focus)},p.slot,false);
  };
  const source=data.geometry.find(p=>p.slot===5),hidden=data.geometry.find(p=>p.slot===7);
  const d=hidden.origin.map((v,i)=>v-source.origin[i]);d[2]-=17;
  const observer={...source,weapon:null,health:100,team:'TERRORIST',fov:90,angles:[Math.atan2(d[2],Math.hypot(d[0],d[1]))*180/Math.PI/3,Math.atan2(d[1],d[0])*180/Math.PI,0]};
  const worldActor={...hidden,team:'CT',weapon:null,flags:0,solid:2};
  window.drawWorld=(on,hp,focus=false)=>view.render({time:100,players:[observer,{...worldActor,health:hp}],effects:[],entities:[],replayBob:false,replayXray:on,replayXrayAim:aim(focus)},observer.slot,false);
  return {backend:view.backend};
 },{data,root,backend});
 assert.equal(prepared.backend,backend);
 async function draw(method,args,name){
  const result=await page.evaluate(([method,args])=>window[method](...args),[method,args]);await page.waitForTimeout(100);const img=await page.locator('#canvas').screenshot();if(name)await fs.writeFile('/tmp/xray-health/'+backend+'-'+name+'.png',img);
  return {result,img};
 }
 async function stats(a,b){
  return page.evaluate(async({a,b})=>{
   const read=async s=>{const i=new Image();i.src='data:image/png;base64,'+s;await i.decode();const c=new OffscreenCanvas(i.width,i.height),ctx=c.getContext('2d');ctx.drawImage(i,0,0);return {w:i.width,h:i.height,data:ctx.getImageData(0,0,i.width,i.height).data};};
   const [x,y]=await Promise.all([read(a),read(b)]);let changed=0,red=0,minY=y.h,maxY=0,sumY=0;
   for(let j=0;j<y.h;j++)for(let i=0;i<y.w;i++){const at=(j*y.w+i)*4,d=Math.abs(x.data[at]-y.data[at])+Math.abs(x.data[at+1]-y.data[at+1])+Math.abs(x.data[at+2]-y.data[at+2]);changed+=d>20;if(d>20&&y.data[at]>y.data[at+1]+20&&y.data[at]>y.data[at+2]+20){red++;minY=Math.min(minY,j);maxY=Math.max(maxY,j);sumY+=j;}}
   return{changed,red,minY,maxY,avgY:sumY/Math.max(1,red)};
  },{a:a.img.toString('base64'),b:b.img.toString('base64')});
 }
 const clearOff=await draw('drawSmoke',['clear',false,1]),clearOn=await draw('drawSmoke',['clear',true,1]);
 assert((await stats(clearOff,clearOn)).changed<=8,'visible actor unchanged');
 const frontOff=await draw('drawSmoke',['front',false,1]),frontOn=await draw('drawSmoke',['front',true,1]);
 assert((await stats(frontOff,frontOn)).changed<=8,'actor in front of smoke unchanged');
 const smoke100Off=await draw('drawSmoke',['both',false,100],'smoke100-off');
 const smoke100=await draw('drawSmoke',['both',true,100], 'smoke100');
 const glow=await stats(smoke100Off,smoke100);assert(glow.changed>100,'small team glow stays visible '+JSON.stringify(glow));
 const smoke50=await draw('drawSmoke',['both',true,50], 'smoke50');
 const smoke1=await draw('drawSmoke',['both',true,1], 'smoke1');
 const smokeUnknown=await draw('drawSmoke',['both',true,null]);
 const smoke50again=await draw('drawSmoke',['both',true,50]);
 assert.equal((await stats(smoke100,smokeUnknown)).changed,0,'unknown HP no red');
 assert.equal((await stats(smoke50,smoke50again)).changed,0,'deterministic reverse seek');
 const s50=await stats(smoke100,smoke50),s1=await stats(smoke100,smoke1);
 assert(s50.red>100&&s1.red>s50.red*1.35&&s1.minY<s50.minY-20,'red damage grows bottom-up '+JSON.stringify({s50,s1}));
 const focus=await draw('drawSmoke',['both',true,50,true],'smoke50-focus');
 assert((await stats(smoke50,focus)).changed>100);
 const world100=await draw('drawWorld',[true,100],'world100'),world1=await draw('drawWorld',[true,1],'world1');
 const w1=await stats(world100,world1);assert(w1.red>0,'wall-hidden pose gains damage fill');
 const dead=await draw('drawSmoke',['both',true,0]);
 assert(!dead.result.camera.xrayModels.includes(11),'dead omitted');
 await page.close();
 const app=await setup(1280,800);
 await app.addInitScript(()=>{window.xrFrames=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...args){if(m.kind==="render"&&m.frame?.replayXray)window.xrFrames.push({time:m.frame.time,hp:m.frame.players.map(p=>[p.slot,p.health])});return post.call(this,m,...args)};});
 await app.goto(url);
 await app.locator('#demo').setInputFiles('/tmp/dust-radio.dem');
 await app.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:120000});
 await app.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await app.locator('#seek').evaluate(e=>{e.step='any';e.value=114.4;e.dispatchEvent(new Event('input',{bubbles:true}));});
 await app.locator('.player[data-slot="5"]:not([disabled])').click();
 await app.locator('#view3').click();
 await app.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-114.4)<.04,null,{timeout:60000});
 while(await app.locator('#xrayToggle').getAttribute('data-mode')!=='full')await app.locator('#xrayToggle').click();
 await app.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'null')?.xrayModels?.includes(10)&&window.xrFrames.some(f=>f.hp.some(([slot,hp])=>slot===10&&hp===60)),null,{timeout:60000});
 const hp=await app.evaluate(()=>[...document.querySelectorAll('.player')].map(e=>[e.dataset.slot,e.children[2].textContent]));
 assert(hp.some(([s,h])=>s==='10'&&h==='60'),'actual recorded health '+JSON.stringify(hp));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({backend,glow,s50,s1,w1,actualHP:hp,actualRendererFrame:await app.evaluate(()=>window.xrFrames.findLast(f=>f.hp.some(([slot,hp])=>slot===10&&hp===60))),actualXrayModels:await app.evaluate(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose).xrayModels)}));
}finally{await browser.close();}
