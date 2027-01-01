import {chromium} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {spawn} from "node:child_process";
import path from "node:path";
import assert from "node:assert/strict";
const out=process.env.REPLAY_TEST_OUT||"/tmp/replay-layer-modes",cache=process.env.REPLAY_ASSETS,fixture=process.env.REPLAY_DEM||process.env.REPLAY_HLTV;
assert(cache&&fixture&&process.env.CHROMIUM&&process.env.REPLAY_URL,"Set REPLAY_ASSETS, REPLAY_DEM (or REPLAY_HLTV), CHROMIUM and REPLAY_URL");
await mkdir(out,{recursive:true});await mkdir(cache,{recursive:true});
const stock="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const manifestBytes=await readFile(path.join(cache,"manifest.json")),manifest=JSON.parse(manifestBytes);
const pending=new Map(),run=(cmd,args)=>new Promise((resolve,reject)=>{const p=spawn(cmd,args,{stdio:"ignore"});p.on("error",reject);p.on("exit",c=>c===0?resolve():reject(Error(cmd+" exit "+c)));});
async function asset(key){
 if(key==="manifest.json")return manifestBytes;
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 const dest=path.join(cache,key);try{return await readFile(dest);}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{await mkdir(path.dirname(dest),{recursive:true});await run("curl",["-fsSL","--max-time","25","--retry","1",stock+key,"-o",dest]);const b=await readFile(dest);if(b.length!==manifest.files[key].bytes)return null;return b;}catch{return null;}})());
 return pending.get(key);
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader"]});
async function page(mobile=false){
 const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile,acceptDownloads:true});
 p.on("pageerror",e=>console.log("ERROR",e.message));
 await p.route(stock+"**",async route=>{const key=route.request().url().slice(stock.length),body=await asset(key);return route.fulfill(body?{body,contentType:key==="manifest.json"?"application/json":"application/octet-stream",headers:{"Access-Control-Allow-Origin":"*"}}:{status:404});});
 await p.addInitScript(()=>{localStorage.setItem("replay-lab:fullscreen-on-rotation","false");});
 await p.goto(process.env.REPLAY_URL);return p;
}
async function set(p,id,v){await p.locator(id).evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event("change",{bubbles:true}));},v);}
async function seek(p,t,render=true){await p.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},t);
 if(render)await p.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.05,t,{timeout:120000});
 else await p.waitForTimeout(150);
}
async function load(p,file,t,slot,backend,bsp=null){
 await p.locator("#demo").setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
 if(bsp)await p.locator("#bsp").setInputFiles(bsp);
 await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:120000});
 await seek(p,t,false);
 if(slot)await p.locator(".player[data-slot='"+slot+"']:not([disabled])").click();
 await set(p,"#gpuBackend",backend);
 await p.locator("#view3").click();
 await p.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.05,t,{timeout:120000});
 await p.waitForTimeout(500);
}
async function still(p,name){await p.screenshot({path:out+"/"+name+".png",animations:"disabled"});console.log("STILL",name);}
async function frames(p,name,count,action){const d=out+"/"+name;await mkdir(d,{recursive:true});for(let i=0;i<count;i++){await action(i);await p.screenshot({path:d+"/"+String(i).padStart(3,"0")+".png",animations:"disabled"});}console.log("FRAMES",name,count);}
const trail=p=>p.locator("#hudAim").evaluate(e=>({source:e.dataset.aimHistorySource,count:+e.dataset.aimHistorySegments,rates:JSON.parse(e.dataset.aimHistorySpeeds||"[]"),markers:+e.dataset.aimHistoryFrameMarks}));
async function waitTrail(p){await p.waitForFunction(()=>+document.querySelector("#hudAim").dataset.aimHistorySegments>1&&JSON.parse(document.querySelector("#hudAim").dataset.aimHistorySpeeds||"[]").some(x=>x.rate!==null&&x.rate>0),null,{timeout:30000});return trail(p);}
try{
 const p=await page();const t=+(process.env.REPLAY_TIME||process.env.REPLAY_HLTV_TIME||131.2),slot=+(process.env.REPLAY_SLOT||process.env.REPLAY_HLTV_SLOT||6);
 await load(p,fixture,t,slot,process.env.BACKEND||"webgl2");
 await p.locator("#profile-review").click();await p.locator("#aimHistoryToggle").check();const a=await waitTrail(p);
 assert.equal(a.source,process.env.REPLAY_AIM_SOURCE||"recordedModelPose");assert.equal(a.rates.length,Math.min(16,a.count));assert(a.rates.every(x=>x.rgb.length===3&&x.rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255)));assert(a.markers>0);
 console.log("Actual recorded viewing-direction speed samples:",a.rates);
 await p.screenshot({path:path.join(out,"aim-speed.png")});
 await seek(p,t+.7);await seek(p,t);const b=await waitTrail(p);assert.deepEqual(a,b);
 await p.keyboard.press("e");assert.deepEqual(await waitTrail(p),a,"playback speed does not alter paused trail measurements");
 await p.locator("#aimHistoryToggle").uncheck();await p.waitForFunction(()=>!document.querySelector("#hudAim").dataset.aimHistorySpeeds,null,{timeout:30000});
 console.log("PASS real DEM colored aim trajectory, actual speed intervals and seek/rewind/speed invariance, opt-in Off");await p.close();
}finally{await browser.close();}
