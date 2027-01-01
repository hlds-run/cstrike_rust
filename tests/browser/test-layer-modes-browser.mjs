import {chromium} from "playwright";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {spawn} from "node:child_process";
import path from "node:path";
import assert from "node:assert/strict";
const out=process.env.REPLAY_TEST_OUT||"/tmp/replay-layer-modes",cache=process.env.REPLAY_ASSETS,fixture=process.env.REPLAY_HLTV;
assert(cache&&fixture&&process.env.CHROMIUM&&process.env.REPLAY_URL,"Set REPLAY_ASSETS, REPLAY_HLTV, CHROMIUM and REPLAY_URL");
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
const pose=p=>p.locator("#view3d").evaluate(v=>JSON.parse(v.dataset.cameraPose||"{}"));
const waitMode=(p,mode)=>p.waitForFunction(mode=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").xrayMode===mode,mode,{timeout:60000});
const important=new Set(["step","ladder","jump","water","shot","weapon","reload","knife","grenade","flash","smoke","bomb","explosion"]);
const markerList=p=>p.locator("#hudAim").evaluate(c=>JSON.parse(c.dataset.soundEspMarkers||"[]"));
async function screenshot(p,name){await p.locator("#canvas3d").screenshot({path:path.join(out,name+".png"),animations:"disabled"});}
try{
 for(const backend of (process.env.BACKENDS||"webgpu,webgl2").split(",")){
  const p=await page();await load(p,fixture,109.375,9,backend);
  await waitMode(p,"off");await screenshot(p,backend+"-off");
  await p.keyboard.press("x");await waitMode(p,"outline");assert.equal(await p.locator("#xrayMode").inputValue(),"outline");assert((await pose(p)).xrayModels.length>0);await screenshot(p,backend+"-outline");
  await p.keyboard.press("x");await waitMode(p,"full");assert.equal(await p.locator("#xrayMode").inputValue(),"full");await screenshot(p,backend+"-full");
  await p.keyboard.press("x");await waitMode(p,"off");
  await p.keyboard.press("z");await p.waitForFunction(()=>JSON.parse(document.querySelector("#hudAim").dataset.soundEspMarkers||'[]').length>0,null,{timeout:30000});
  assert.equal(await p.locator("#soundEspMode").inputValue(),"important");const a=await markerList(p);assert(a.every(x=>important.has(x.category))); assert(a.some(x=>x.category==="step"));
  await p.keyboard.press("z");assert.equal(await p.locator("#soundEspMode").inputValue(),"all");await p.waitForTimeout(100);const b=await markerList(p);assert(b.length>=a.length);
  await p.keyboard.press("z");assert.equal(await p.locator("#soundEspMode").inputValue(),"off");
  await p.locator("#layersToggle").click();await p.locator("#xrayMode").selectOption("full");await p.locator("#soundEspMode").selectOption("important");
  await p.locator("#controlPanelClose").click();await waitMode(p,"full");
  await p.locator("#profile-review").click();assert.equal(await p.locator("#soundEspMode").inputValue(),"off");await p.locator("#profile-match").click();assert.equal(await p.locator("#soundEspMode").inputValue(),"important");
  await p.locator("#profile-clean").click();await waitMode(p,"off");await p.locator("#profile-match").click();await waitMode(p,"full");
  assert.equal(await p.locator("#soundEspMode").inputValue(),"important");
  console.log("PASS",backend,"real HLTV X-ray modes, Sound ESP filter, profiles, Layers direct selection");await p.close();
 }
 const p=await page(true);await load(p,fixture,109.375,null,"webgl2");
 await p.locator("#mobileMore").click();await p.locator("#control-tab-layers").click();await p.locator("#xrayMode").selectOption("outline");await p.locator("#soundEspMode").selectOption("all");await p.locator("#controlPanelClose").click();await waitMode(p,"outline");assert.equal(await p.locator("#soundEspMode").inputValue(),"all");assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));console.log("PASS mobile Layers selects");
}finally{await browser.close();}
