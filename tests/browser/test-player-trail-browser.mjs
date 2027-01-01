import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import path from "node:path";
const run=promisify(execFile),root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/",cache=process.env.REPLAY_ASSETS;
const manifest=JSON.parse(await fs.readFile(cache+"/manifest.json")),pending=new Map();
async function asset(key){
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 const dest=path.join(cache,key);try{return await fs.readFile(dest);}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run("curl",["-fsSL","--max-time","40","--retry","1",root+key,"-o",dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null;}})());
 return pending.get(key);
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-dev-shm-usage","--disable-webgpu"]});
const errors=[];
try {
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.on("pageerror",e=>{errors.push(e.message);console.log("PAGE ERROR",e.message)});
 await p.route(root+"**",async r=>{const key=r.request().url().slice(root.length),body=key==="manifest.json"?await fs.readFile(cache+"/manifest.json"):await asset(key);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await p.goto(process.env.REPLAY_URL);
 await p.waitForSelector("#profileSwitch");
 await p.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled&&!document.querySelector("#view3").disabled,null,{timeout:150000});
 const seek=async t=>p.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
 await seek(91.51322479248046);
 await p.locator(".player[data-slot='5']:not([disabled])").click();
 await p.locator("#gpuBackend").evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});
 await p.locator("#view3").click();
 await p.waitForFunction(()=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-91.51322479248046)<.04,null,{timeout:120000});
 const pose=()=>p.locator('#view3d').getAttribute('data-camera-pose').then(JSON.parse);
 assert.equal((await pose()).reviewHistory,null);
 await p.locator('#layersToggle').click();
 const checkbox=p.locator('#playerTrailToggle');
 assert(await checkbox.isVisible());assert(!(await checkbox.isChecked()));
 await checkbox.check();await p.locator('#controlPanelClose').click();
 // First person: checkbox preference exists, but do not render trajectory.
 await p.locator('#viewer[data-camera-mode="in-eye"]').waitFor();assert.equal((await pose()).reviewHistory,null);
 await p.locator('#chase').click();
 await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.reviewHistory?.storedSamples>3&&c.reviewHistory?.path.length>0&&+document.querySelector('#hudAim').dataset.playerTrailSegments>0;},null,{timeout:120000});
 const c=await pose();assert.equal(c.reviewHistory.slot,5);assert.equal(c.reviewHistory.source,'recordedEntityOrigin');assert.equal(c.reviewHistory.ghosts.length,0);
 assert(c.reviewHistory.path.every(v=>v.age>=0&&v.age<=3.1&&v.edge.flat().every(v=>Number.isFinite(v)&&v>=-.001&&v<=1.001)));
 assert.equal(await p.locator('#hudAim').getAttribute('data-review-ghost-poses'),null);
 console.log('trail evidence',c.reviewHistory.storedSamples,c.reviewHistory.path.length);
 // Seek resets from the actual recording rather than appending previous
 // positions from the user's playback path.
 const later=93;await seek(later);await p.waitForFunction(t=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-t)<.04,later);
 const before=await pose();assert.equal(before.reviewHistory?.slot,5);
 await seek(91.51322479248046);await p.waitForFunction(()=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-91.51322479248046)<.04);
 assert.deepEqual((await pose()).reviewHistory.path,c.reviewHistory.path);
 await p.locator('#profile-clean').click();await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.reviewHistory===null&&!document.querySelector('#hudAim').hasAttribute('data-player-trail-segments');});
 await p.locator('#profile-match').click();await p.waitForFunction(()=>+document.querySelector('#hudAim').dataset.playerTrailSegments>0);
 await p.locator('#layersToggle').click();assert(await checkbox.isChecked());await checkbox.uncheck();await p.locator('#controlPanelClose').click();
 await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.reviewHistory===null&&!document.querySelector('#hudAim').hasAttribute('data-player-trail-segments');});
 assert.deepEqual(errors,[]);console.log('PASS actual 3D player-only trail, default-off, Chase-only, rewind, Clean and toggle');
} finally {await browser.close();}
