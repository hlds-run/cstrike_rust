import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFileSync} from 'node:child_process';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',url=process.env.REPLAY_URL||'http://127.0.0.1:8781/',backend=process.env.BACKEND||'webgpu';
const data=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',`import fs from 'node:fs'; import {initSync,Replay} from './web/pkg/cstrike_web.js';initSync({module:fs.readFileSync('./web/pkg/cstrike_web_bg.wasm')});let r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){};let f=JSON.parse(r.frame(161.7));console.log(JSON.stringify({smoke:f.effects.find(e=>e.kind==='smokeGrenade'),player:f.players.find(p=>p.slot===10)}));r.free();`],{encoding:'utf8'}));
assert(data.smoke&&data.player);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
try {
 const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route(url.replace(/\/$/,'')+'/smoke-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.route(root+'**',async r=>{
  const name=r.request().url().slice(root.length),file=name==='manifest.json'?process.env.REPLAY_CATALOG:name==='maps/de_dust2.bsp'?process.env.REPLAY_BSP:name==='maps/de_dust2.wad'?process.env.REPLAY_WAD:process.env.REPLAY_ASSETS+'/'+name;
  const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});
 });
 await page.goto(url.replace(/\/$/,'')+'/smoke-test');
 await page.evaluate(async({data,root,backend})=>{
   const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
   const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,null,manifest,backend,'main');
   await view.loadModels([],[],()=>true,[{sprite:data.smoke.sprite}]);
   const p=data.player,eye=p.origin.map((v,i)=>v+(i===2?17:0)),d=data.smoke.origin.map((v,i)=>v-eye[i]);
   p.angles=[Math.atan2(d[2],Math.hypot(d[0],d[1]))*180/Math.PI/3,Math.atan2(d[1],d[0])*180/Math.PI,0];delete p.weapon;
   window.drawSmoke=(on,time)=>view.render({time,players:[p],effects:on?[data.smoke]:[],entities:[],replayBob:false},p.slot,false);
 },{data,root,backend});
 const off=await page.evaluate(t=>window.drawSmoke(false,t),data.smoke.time+1);
 const before=await page.locator('#canvas').screenshot();
 const on=await page.evaluate(t=>window.drawSmoke(true,t),data.smoke.time+1);
 const after=await page.locator('#canvas').screenshot();
 assert(on.camera.effectMarkers.some(e=>e.kind==='smokeGrenade'));
 const changed=await page.evaluate(async ([a,b])=>{
   async function load(x){const img=new Image();img.src='data:image/png;base64,'+x;await img.decode();const c=new OffscreenCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
   const [x,y]=await Promise.all([load(a),load(b)]);let changed=0;for(let i=0;i<x.length;i+=4){if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>30)changed++;}return changed;
 },[before.toString('base64'),after.toString('base64')]);
 await fs.writeFile('/tmp/replay-smoke-before-'+backend+'.png',before);await fs.writeFile('/tmp/replay-smoke-after-'+backend+'.png',after);
 console.log('Recorded cloud changed framebuffer pixels:',changed,backend);
 assert(changed>3000,'smoke must visibly change the framebuffer');assert.deepEqual(errors,[]);
}finally{await browser.close()}
