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
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-dev-shm-usage",...(process.env.BACKEND==="webgpu"?["--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader"]:["--disable-webgpu"])]});
const errors=[];
async function newPage(opts={}){
 const p=await browser.newPage({viewport:{width:1440,height:900},...opts});p.on("pageerror",e=>{errors.push(e.message);console.log("PAGE ERROR",e.message)});
 await p.route(root+"**",async r=>{const key=r.request().url().slice(root.length),body=key==="manifest.json"?await fs.readFile(cache+"/manifest.json"):await asset(key);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await p.goto(process.env.REPLAY_URL);await p.evaluate(v=>{globalThis.__testBackend=v;},process.env.BACKEND||"webgl2");await p.waitForSelector("#profileSwitch");
 return p;
}
async function load(p,file,time,slot){
 await p.locator("#demo").setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled&&!document.querySelector("#view3").disabled,null,{timeout:150000});
 await p.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},time);
 if(slot)await p.locator(".player[data-slot='"+slot+"']:not([disabled])").click();
 await p.locator("#gpuBackend").evaluate(e=>{e.value=globalThis.__testBackend||"webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});
 await p.locator("#view3").click();await p.waitForFunction(t=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-t)<.04,time,{timeout:120000});assert.equal(await p.locator("#view3d").getAttribute("data-backend"),process.env.BACKEND||"webgl2");
}
try {
 const p=await newPage();await load(p,process.env.REPLAY_DEM,91.51322479248046,5);
 const pose=()=>p.locator('#view3d').getAttribute('data-camera-pose').then(JSON.parse);
 assert.deepEqual((await pose()).reviewHitboxes,[]);assert.equal((await pose()).reviewHistory,null);
 await p.locator('#profile-review').click();
 await p.locator('#observerSettings>summary').click();await p.locator('#control-tab-review').click();
 await p.getByText('Historical poses & hitboxes',{exact:true}).click();
 await p.locator('#historicalPosesToggle').check();await p.locator('#mdlHitboxesToggle').check();
 await p.locator('#controlPanelClose').click();
 await p.locator('#chase').click();
 await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.reviewHistory?.storedSamples>3&&c.reviewHistory?.path.length>0&&c.reviewHistory?.ghosts.length>0&&c.reviewHitboxes?.some(a=>a.boxes.length>0);},null,{timeout:120000});
 const c=await pose();assert.equal(c.reviewHistory.slot,5);assert.equal(c.reviewHistory.source,'recordedEntityOrigin');assert(c.reviewHistory.ghosts.length<=4);
 const edges=[...c.reviewHistory.path.map(p=>p.edge),...c.reviewHistory.ghosts.flatMap(a=>a.boxes.flatMap(b=>b.edges)),...c.reviewHitboxes.flatMap(a=>a.boxes.flatMap(b=>b.edges))];assert(edges.every(e=>e.flat().every(v=>Number.isFinite(v)&&v>=-.001&&v<=1.001)));
 await p.screenshot({path:'/tmp/review-geometry-'+(process.env.BACKEND||'webgl2')+'.png'});
 await p.locator('#profile-clean').click();await p.waitForFunction(()=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return c.reviewHistory===null&&c.reviewHitboxes?.length===0;});
 assert.deepEqual(errors,[]);console.log('PASS actual 3D geometry',process.env.BACKEND||'webgl2',{recordedSamples:c.reviewHistory.storedSamples,path:c.reviewHistory.path.length,ghosts:c.reviewHistory.ghosts.length,actors:c.reviewHitboxes.length,edges:edges.length});await p.close();
} finally {await browser.close();}
