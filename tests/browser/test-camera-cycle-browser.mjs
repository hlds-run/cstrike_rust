import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
const run=promisify(execFile), root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',assets=process.env.REPLAY_ASSETS,cache=process.env.REPLAY_CACHE||assets;
const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json')),pending=new Map();
async function getAsset(key){
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 for(const dir of [assets,cache])try{return await fs.readFile(path.join(dir,key));}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{const dest=path.join(cache,key);await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());
 return pending.get(key);
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const errors=[];
async function open(file,options={}){
 const p=await browser.newPage({viewport:{width:1440,height:900},...options});p.on('pageerror',e=>errors.push(e.message));
 await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:150000});await p.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:60000});await p.locator('#view3').click();await p.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose,null,{timeout:90000});return p;
}
const current=p=>p.locator('#viewer').getAttribute('data-camera-mode');
const next=p=>p.locator('#viewer').getAttribute('data-next-camera-mode');
const director=p=>p.locator('#directorAuto').getAttribute('aria-pressed');
const pose=p=>p.locator('#view3d').evaluate(e=>JSON.parse(e.dataset.cameraPose));
async function state(p,mode){
 await p.waitForFunction(m=>{const v=document.querySelector('#viewer'),p=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return v.dataset.cameraMode===m&&(m==='free'?p.directorSource==='freeCamera':m==='chase'?p.firstPersonPlayer===null&&p.directorSource!=='freeCamera':Number.isInteger(p.firstPersonPlayer));},mode,{timeout:45000});
 assert.match(await p.locator('#chase').getAttribute('aria-label'),new RegExp(mode==='free'?'Free camera':mode==='chase'?'Chase camera':'First-person'));
}
function physical(p,key,code,repeat=false,selector='body'){return p.locator(selector).evaluate((el,e)=>{el.dispatchEvent(new KeyboardEvent('keydown',{...e,bubbles:true,cancelable:true}));},{key,code,repeat});}
try{
 let p=await open(process.env.REPLAY_HLTV);
 if(await director(p)==='true')await p.locator('#directorAuto').click();
 await state(p,'in-eye');
 assert.equal(await next(p),'chase');
 // Russian layout: physical C sends Cyrillic с; hold/repeating C does not skip.
 await physical(p,'с','KeyC');await state(p,'chase');assert.equal(await director(p),'false');
 await physical(p,'с','KeyC',true);assert.equal(await current(p),'chase');
 await p.keyboard.press('c');await state(p,'free');assert.equal(await director(p),'false');
 const t=await p.locator('#view3d').getAttribute('data-replay-frame-time'),start=await pose(p);
 // KeyA remains a strafe, not Auto Director.
 await p.keyboard.down('a');await p.waitForTimeout(300);await p.keyboard.up('a');await p.waitForFunction(origin=>Math.hypot(...JSON.parse(document.querySelector('#view3d').dataset.cameraPose).origin.map((v,i)=>v-origin[i]))>2,start.origin);
 assert.equal(await director(p),'false');assert.equal(await current(p),'free');assert.equal(await p.locator('#view3d').getAttribute('data-replay-frame-time'),t);
 await physical(p,'с','KeyC');await state(p,'in-eye');
 if(await p.locator('#directorAuto').isEnabled()){
  await physical(p,'ф','KeyA');assert.equal(await director(p),'true');
  await physical(p,'ф','KeyA',true);assert.equal(await director(p),'true');
  await p.keyboard.press('a');assert.equal(await director(p),'false');
  await p.keyboard.press('d');assert.equal(await director(p),'true');await p.keyboard.press('a');assert.equal(await director(p),'false');
 }
 await physical(p,'с','KeyC',false,'#speed');assert.equal(await current(p),'in-eye');
 await physical(p,'ф','KeyA',false,'#speed');assert.equal(await director(p),'false');
 await p.evaluate(()=>{const e=document.createElement('span');e.id='testEditable';e.contentEditable='true';document.body.append(e);});
 await physical(p,'с','KeyC',false,'#testEditable');assert.equal(await current(p),'in-eye');await physical(p,'ф','KeyA',false,'#testEditable');assert.equal(await director(p),'false');
 // Existing O, toolbar, and player selection use the same presentation state.
 await p.keyboard.press('o');await state(p,'free');await p.keyboard.press('o');await state(p,'in-eye');
 await p.locator('#chase').click();await state(p,'chase');
 await p.locator('#chase').click();await state(p,'free');
 await p.locator('.roster .player:not([disabled])').first().click();await state(p,'in-eye');assert.equal(await director(p),'false');
 await p.locator('#fullscreen').click();await p.waitForFunction(()=>document.fullscreenElement||document.querySelector('#viewer').classList.contains('immersive'));
 await p.keyboard.press('c');await state(p,'chase');await p.keyboard.press('c');await state(p,'free');await p.keyboard.press('c');await state(p,'in-eye');
 await p.locator('#fullscreen').click();await p.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('#viewer').classList.contains('immersive'));await p.close();
 console.log('PASS actual HLTV: full cycle, physical Cyrillic keys, repeat safety, A/D context, text controls, toolbar/selection/fullscreen');
 // Real POV on a phone-sized viewport (desktop browser emulation).
 p=await open(process.env.REPLAY_POV,{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await state(p,'in-eye');
 const first=await next(p);
 await p.locator('#mobileMore').click();
 await p.locator('#chase').click();await state(p,first);
 if(first==='chase'){await p.locator('#chase').click();await state(p,'free');}
 assert.equal(await p.locator('#freeCameraPad').isVisible(),true);assert.equal(await p.locator('#freeCameraHint').isVisible(),true);
 if(await p.locator('#freeCameraToggle').isVisible()){await p.locator('#freeCameraToggle').click();await state(p,'in-eye');}else{await p.locator('#chase').click();await state(p,'in-eye');}
 assert.equal(await p.locator('#freeCameraPad').isHidden(),true);
 await p.close();assert.deepEqual(errors,[]);
 console.log('PASS actual POV, 390x844 touch layout, camera cycle with next='+first+', no actor fabrication, touch controls and return to in-eye');
}finally{await browser.close();}
