import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFileSync} from 'node:child_process';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',url=process.env.REPLAY_URL||'http://127.0.0.1:8782/',backend=process.env.BACKEND||'webgpu';
const data=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',`import fs from 'node:fs'; import {initSync,Replay} from './web/pkg/cstrike_web.js';initSync({module:fs.readFileSync('./web/pkg/cstrike_web_bg.wasm')});let r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){};let f=JSON.parse(r.frame(161.7));console.log(JSON.stringify({smoke:f.effects.find(e=>e.kind==='smokeGrenade'),player:f.players.find(p=>p.slot===10)}));r.free();`],{encoding:'utf8'}));
assert(data.smoke&&data.player);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
try {
 const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});page.on('console',e=>{if(e.type()==='error')console.log('CONSOLE',e.text())});
 await page.route(url.replace(/\/$/,'')+'/smoke-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.route(root+'**',async r=>{
  const name=r.request().url().slice(root.length),file=name==='manifest.json'?process.env.REPLAY_CATALOG:process.env.REPLAY_ASSETS+'/'+name;
  const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});
 });
 await page.goto(url.replace(/\/$/,'')+'/smoke-test');
 await page.evaluate(async({data,root,backend})=>{
   const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
   const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,null,manifest,backend,'main');
   const p={...data.player,angles:[0,90,0],weapon:null,health:100,team:"CT",fov:90};
   const actor={...p,slot:11,team:"TERRORIST",model:"leet",name:"Test actor",gaitsequence:0,sequence:0,frame:0,angles:[0,270,0]};
   if(view.backend!==backend)throw Error("Expected "+backend+", got "+view.backend);
   await view.loadModels([p,actor],[],()=>true,[data.smoke]);
   window.drawSmoke=(targetY,smokeY,on,age=1)=>{
     const smoke={...data.smoke,origin:[p.origin[0],smokeY,data.smoke.origin[2]]};
     return view.render({time:smoke.time+age,players:[p,{...actor,origin:[p.origin[0],targetY,p.origin[2]]}],effects:smokeY===null?[]:[smoke],entities:[],replayBob:false,replayXray:on},p.slot,false);
   };
 },{data,root,backend});
 const test=async(targetY,smokeY,age=1)=>{
   const off=await page.evaluate(a=>window.drawSmoke(...a),[targetY,smokeY,false,age]);const before=await page.locator('#canvas').screenshot();
   const on=await page.evaluate(a=>window.drawSmoke(...a),[targetY,smokeY,true,age]);const after=await page.locator('#canvas').screenshot();
   const changed=await page.evaluate(async ([a,b])=>{
     async function load(x){const img=new Image();img.src='data:image/png;base64,'+x;await img.decode();const c=new OffscreenCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
     const [x,y]=await Promise.all([load(a),load(b)]);let changed=0,orange=0;for(let i=0;i<x.length;i+=4){if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>30){changed++;if(y[i]>y[i+2]+45&&y[i+1]>y[i+2]+30)orange++;}}return {changed,orange};
   },[before.toString('base64'),after.toString('base64')]);
   console.log({targetY,smokeY,age,occluders:on.camera.smokeOccluders,actors:on.camera.actors,changed});
   await fs.writeFile('/tmp/xray-smoke-'+backend+'-'+targetY+'-'+smokeY+'-'+age+'-on.png',after);
   return {off,on,changed};
 };
 const clear=await test(1520,null);
 const front=await test(1520,1730);
 const inside=await test(1520,1520);
 const through=await test(1520,1470);
 const expired=await test(1520,1520,31);
 for(const result of [clear,front,inside,through,expired]){
   assert.equal(result.on.camera.actors[0].occluded,false,'BSP alone must not obstruct the fixture');
   assert.deepEqual(result.on.camera.xrayModels,[11]);
 }
 for(const result of [clear,front,expired])assert(result.changed.changed<=8,'unobstructed model must remain unchanged');
 for(const result of [inside,through]){assert(result.on.camera.smokeOccluders>0);assert(result.changed.orange>200,'smoke must reveal the posed player contour');}
 assert.equal(expired.on.camera.smokeOccluders,0);
 console.log('PASS clear, in front of smoke, in smoke, through smoke, expired smoke',backend);
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
