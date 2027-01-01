import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {REPLAY_ASSETS,REPLAY_CATALOG}=process.env;
const gl=process.env.BACKEND==='webgl2',browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const poses=[{model:42,faces:[['aaatrigger',[260,534,-103.5],[-1,0,0]]]},{model:43,faces:[['aaatrigger',[-92,262,-103.5],[-1,0,0]]]},{model:44,faces:[['aaatrigger',[684,262,-103.5],[-1,0,0]]]}];
try{
 const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',e=>{if(e.type()==='error')console.log('error',e.text())});
 const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),file=name==='manifest.json'?REPLAY_CATALOG:REPLAY_ASSETS+'/'+name;const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404})});
 await page.goto(process.env.REPLAY_URL||'http://127.0.0.1:8782/');await page.evaluate(async({root,backend})=>{
 document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
 const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json());const bsp=await fetch(root+'maps/de_train.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_train.wad').then(r=>r.arrayBuffer());const view=await api.createView(document.querySelector('#testCanvas'),'de_train',bsp,wad,null,manifest,backend,'main');
 view.gamma(2.7,1.5);view.shadowLift(.75);
 window.drawLadder=async({center,normal,model,mode})=>{const yaw=Math.atan2(-normal[1],-normal[0])*180/Math.PI;const origin=center.map((v,i)=>v+normal[i]*65-(i===2?17:0));const p={slot:1,origin,angles:[0,yaw,0],solid:2,health:100,fov:90};const entities=mode===null?[]:[{model:'*'+model,origin:[0,0,0],angles:[0,0,0],mode,amount:255,color:[0,0,0]}];return view.render({time:10,players:[p],entities,matchMapCrc:true,replayBob:false},1,false);};
 },{root,backend:gl?'webgl2':'webgpu'});
 for(const p of poses){
  const [name,center,normal]=p.faces[0];
  let baseline;for(const mode of [null,0,4]){await page.evaluate(v=>window.drawLadder(v),{center,normal,model:p.model,mode});const shot=await page.locator('#testCanvas').screenshot({path:'/tmp/train-ladder-'+p.model+'-'+mode+'-'+(gl?'gl':'gpu')+'.png'});const pixels=await page.evaluate(async b=>{const i=new Image();i.src='data:image/png;base64,'+b;await i.decode();const c=new OffscreenCanvas(i.width,i.height),ctx=c.getContext('2d');ctx.drawImage(i,0,0);const a=ctx.getImageData(0,0,c.width,c.height).data;let magenta=0;for(let j=0;j<a.length;j+=4)if(a[j]>120&&a[j+2]>100&&a[j+1]<a[j]*.7&&a[j+1]<a[j+2]*.7)magenta++;return magenta},shot.toString('base64'));console.log(p.model,name,mode,pixels); if(mode===null){baseline=shot;assert.equal(pixels,0);}else{assert.deepEqual(shot,baseline,'recorded gameplay volume must not alter pixels');assert.equal(pixels,0);}}
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
