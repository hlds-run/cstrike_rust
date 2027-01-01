import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
const run=promisify(execFile), root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/', assets=process.env.REPLAY_ASSETS,backend=process.env.BACKEND||'webgpu';const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json'));const pending=new Map();const getAsset=async key=>{if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;const dest=path.join(assets,key);try{return await fs.readFile(dest)}catch{} if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);return await fs.readFile(dest)}catch{return null}})());return pending.get(key);};
const args=backend==='webgl2'?['--no-sandbox','--disable-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader'];const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await p.goto(process.env.REPLAY_URL||'http://127.0.0.1:8832/');
 const file=process.env.REPLAY_DEMO;const raw=await fs.readFile(file);const a=Buffer.from('events/decal_reset.sc'),b=Buffer.from('events/decal_omitx.sc');const off=raw.indexOf(a);assert(off>=0&&raw.indexOf(a,off+1)<0&&a.length===b.length);b.copy(raw,off); // Deliberately omit the recognized script name while preserving all recorded packets.
 await p.locator('#demo').setInputFiles({name:'pov-with-unrecognized-reset-script.dem',mimeType:'application/octet-stream',buffer:raw});
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:180000});
 await p.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 const t=Number(process.env.REPLAY_BOUNDARY||4957.29345703125),before=t-.2,after=t+.1;
 const seek=async time=>p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},time);
 await seek(before);await p.locator('#view3').click();
 const state=async(time,count)=>{await p.waitForFunction(({time,count})=>{const v=document.querySelector('#view3d'),c=JSON.parse(v.dataset.cameraPose||'null');return Math.abs(+v.dataset.replayFrameTime-time)<.06&&c?.recordedCorpses&&c.recordedCorpses.length===count;},{time,count},{timeout:120000});return JSON.parse(await p.locator('#view3d').getAttribute('data-camera-pose')).recordedCorpses;};
 const old=await state(before,4);assert.equal(await p.locator('#view3d').getAttribute('data-backend'),backend);
 await seek(after);assert.equal((await state(after,0)).length,0);
 await seek(before);assert.deepEqual(await state(before,4),old);
 await p.locator('#play').click();await p.waitForFunction(t=>{const v=document.querySelector('#view3d'),c=JSON.parse(v.dataset.cameraPose||'null');return +v.dataset.replayFrameTime>=t&&+v.dataset.replayFrameTime<t+2&&c?.recordedCorpses?.length===0},t,{timeout:15000});await p.locator('#play').click();
 assert.deepEqual(errors,[]);console.log('PASS rendered POV',backend,'missing-script round boundary, seek and continuous playback; restored',old.length,'recorded corpses on rewind');
}finally{await browser.close()}
