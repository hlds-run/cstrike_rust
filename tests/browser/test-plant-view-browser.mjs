import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
const run=promisify(execFile), root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/', assets=process.env.REPLAY_ASSETS,backend=process.env.BACKEND||'webgpu';
const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json'));const pending=new Map();
const getAsset=async key=>{
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 const dest=path.join(assets,key);try{return await fs.readFile(dest)}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());return pending.get(key);
};
const args=backend==='webgl2'?['--no-sandbox','--disable-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(process.env.REPLAY_DEMO);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled&&document.querySelectorAll('.timeline-objective-action[data-action=plant]').length>1,null,{timeout:240000});
 const start=+await p.locator('.timeline-objective-action[data-action=plant]').first().getAttribute('data-time'),slot=+process.env.PLANT_SLOT;
 await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 const seek=async t=>p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
 await seek(start+1.25);await p.locator(`.player[data-slot="${slot}"]:not([disabled])`).click();await p.locator('#view3').click();
 const moment=async dt=>{const t=start+dt;await seek(t);await p.waitForFunction(({t,slot})=>{const v=document.querySelector('#view3d'),a=JSON.parse(v.dataset.viewAnimation||'null'),c=JSON.parse(v.dataset.cameraPose||'null');return Math.abs(+v.dataset.replayFrameTime-t)<.04&&a?.sequence===3&&a.frame>0&&c?.firstPersonPlayer===slot&&v.dataset.viewAnimationSource==='reconstructedPlantAnimation'}, {t,slot},{timeout:90000});return p.locator('#view3d').evaluate(v=>({time:+v.dataset.replayFrameTime,anim:JSON.parse(v.dataset.viewAnimation),source:v.dataset.viewAnimationSource,start:+v.dataset.viewAnimationEventTime}));};
 const a=await moment(1.25);await p.locator('#canvas3d').screenshot({path:`/tmp/plant-${backend}-1.png`});const b=await moment(1.65);await p.locator('#canvas3d').screenshot({path:`/tmp/plant-${backend}-2.png`});const c=await moment(2.45);await p.locator('#canvas3d').screenshot({path:`/tmp/plant-${backend}-3.png`});const rewind=await moment(1.25);
 assert.equal(a.start,start);assert(a.anim.frame<b.anim.frame&&b.anim.frame<c.anim.frame);assert(Math.abs(a.anim.frame-rewind.anim.frame)<.03);assert.equal(await p.locator('#view3d').getAttribute('data-backend'),backend);
 await seek(start+3.3);await p.waitForFunction(t=>{const v=document.querySelector('#view3d');return Math.abs(+v.dataset.replayFrameTime-t)<.04&&v.dataset.viewAnimationSource!=='reconstructedPlantAnimation';},start+3.3,{timeout:60000});assert.deepEqual(errors,[]);
 console.log('PASS actual demo native pressbutton',backend,start,slot,a,b,c,rewind);
}finally{await browser.close()}
