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
 await p.addInitScript(()=>localStorage.setItem("replay-lab:fullscreen-on-rotation","false"));await p.goto(process.env.REPLAY_URL);await p.evaluate(v=>{globalThis.__testBackend=v;},process.env.BACKEND||"webgl2");await p.waitForSelector("#profileSwitch");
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
const screenshot=async(p,n)=>p.screenshot({path:"/tmp/cinema-"+n+".png"});
try{
 const p=await newPage();
 // All original controls survive relocation, and remain unique. Required IDs
 // are derived from the static template rather than a hand-picked subset.
 const originalIds=(await fs.readFile("index.html","utf8")).matchAll(/\bid="([^"]+)"/g);
 for(const [,id] of originalIds)assert.equal(await p.locator('[id="'+id+'"]').count(),1,"Missing or duplicate "+id);
 console.log("PASS all original control IDs present exactly once");
 await load(p,process.env.REPLAY_DEM,178.7,5);
 assert.equal(await p.locator("#viewer").getAttribute("data-profile"),"match");assert(!(await p.locator("#reviewStrip").isVisible()));assert(!(await p.locator("#aimHistoryToggle").isVisible()));
 await screenshot(p,"desktop-match");
 await p.locator("#layersToggle").click();assert(await p.locator("#control-page-layers").isVisible());await p.locator("#xrayMode").selectOption("full");assert.equal(await p.locator("#xrayToggle").getAttribute("aria-pressed"),"true");
 await p.locator("#radarSize").selectOption("off");assert(!(await p.locator("#radarBox").isVisible()));await p.locator("#radarSize").selectOption("auto");await p.locator("#xrayNameToggle").uncheck();await p.locator("#xrayNameToggle").check();await screenshot(p,"desktop-layers");
 await p.keyboard.press("Escape");assert(!(await p.locator("#controlPanel").isVisible()));
 const tick=await p.locator("#view3d").getAttribute("data-replay-frame-time");
 await p.locator("#profile-review").click();assert(await p.locator("#reviewStrip").isVisible());await p.locator("#noRecoil").check();await p.locator("#noSpread").check();await p.locator("#aimHistoryToggle").check();await p.locator("#layersToggle").click();await p.locator("#soundEspMode").selectOption("all");await p.locator("#controlPanelClose").click();await screenshot(p,"desktop-review");
 await p.locator("#profile-match").click();assert(!(await p.locator("#reviewStrip").isVisible()));assert(!(await p.locator("#noRecoil").isChecked()));assert.equal(await p.locator("#soundEspMode").inputValue(),"off");
 await p.locator("#profile-review").click();assert(await p.locator("#noRecoil").isChecked());assert(await p.locator("#noSpread").isChecked());assert(await p.locator("#aimHistoryToggle").isChecked());assert.equal(await p.locator("#soundEspMode").inputValue(),"all");
 await p.locator("#profile-clean").click();assert.equal(await p.locator("#viewer").getAttribute("data-hud-mode"),"clean");assert(!(await p.locator(".scoreline").isVisible()));assert(!(await p.locator("#rosterCT").isVisible()));assert(!(await p.locator("#radarBox").isVisible()));assert(!(await p.locator("#reviewStrip").isVisible()));await screenshot(p,"desktop-clean");
 await p.locator("#profile-review").click();assert(await p.locator("#noRecoil").isChecked());assert.equal(await p.locator("#view3d").getAttribute("data-replay-frame-time"),tick);assert.equal(await p.locator("#viewer").getAttribute("data-hud-mode"),"broadcast");
 await p.locator("#observerSettings>summary").click();assert(await p.locator("#control-page-settings").isVisible());assert(!(await p.locator("#hltvRecoilEstimateToggle").isVisible()));await p.getByText("Advanced",{exact:true}).click();assert(!(await p.locator("#hltvRecoilEstimateToggle").isVisible()));await p.getByText("Experimental",{exact:true}).click();assert(await p.locator("#hltvRecoilEstimateToggle").isVisible());await screenshot(p,"desktop-experimental");await p.keyboard.press("Escape");
 await p.locator("#profile-match").click();
 // Fullscreen remains independent of the playback and panel state.
 await p.evaluate(()=>{document.querySelector("#viewer").requestFullscreen=undefined;});
 await p.locator("#fullscreen").click();await p.waitForFunction(()=>document.querySelector("#viewer").classList.contains("immersive"));const canvasBefore=await p.locator("#canvas3d").boundingBox();await p.mouse.move(1100,300);await p.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",null,{timeout:6000});await p.locator("#replayToolbar").waitFor({state:"hidden",timeout:2000});assert.deepEqual(await p.locator("#canvas3d").boundingBox(),canvasBefore);await p.mouse.move(1101,301);await p.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="false");await p.locator("#fullscreen").click();await p.close();
 console.log("PASS Match/Review/Clean, preserved review options/time, layers, deep experimental disclosure, fullscreen idle/restore");
 const mobile=await newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
 await load(mobile,process.env.REPLAY_POV,4974.084863281316,null);
 for(const [w,h] of [[390,844],[320,568],[844,390],[568,320]]){
  await mobile.setViewportSize({width:w,height:h});await mobile.evaluate(()=>window.scrollTo(0,0));await mobile.waitForTimeout(100);
  const measure=await mobile.evaluate(()=>{const box=e=>e.getBoundingClientRect().toJSON();return{w:innerWidth,h:innerHeight,scrollWidth:document.documentElement.scrollWidth,field:box(document.querySelector(".field")),play:box(document.querySelector("#play")),more:box(document.querySelector("#mobileMore")),full:box(document.querySelector("#fullscreen")),profile:box(document.querySelector("#profileSwitch"))};});
  console.log("mobile",w,h,JSON.stringify(measure));assert(measure.scrollWidth<=w+1,"horizontal overflow");assert(measure.more.right<=w+1&&measure.full.right<=w+1,"controls off-screen");assert(measure.play.bottom<=h+1&&measure.more.bottom<=h+1&&measure.full.bottom<=h+1,"transport off-screen");
  if(h>w)assert(Math.abs(measure.field.width/measure.field.height-16/9)<.02);else {const card=await mobile.locator("#observedPlayer").boundingBox();assert(card.x+card.width<measure.field.x+measure.field.width/2,"player card covers central aim");}
  await screenshot(mobile,"mobile-"+w+"x"+h);
  await mobile.locator("#mobileMore").tap();assert(await mobile.locator("#control-page-watch").isVisible());await mobile.locator("#control-tab-layers").tap();assert(await mobile.locator("#control-page-layers").isVisible());
  const r=await mobile.locator("#controlPanel").boundingBox();assert(r.x>=0&&r.y>=0&&r.x+r.width<=w+1&&r.y+r.height<=h+1,"sheet off-screen");await screenshot(mobile,"sheet-"+w+"x"+h);await mobile.locator("#controlPanelClose").tap();
 }
 // At the narrowest landscape the profile switch and player choice are
 // available from the Watch sheet, not squeezed into the primary controls.
 await mobile.locator("#mobileMore").tap();assert(await mobile.locator("#watchPlayerSelect option").count()>1);
 await mobile.locator("#watchProfileSelect").selectOption("review");assert(await mobile.locator("#reviewStrip").isVisible());await mobile.locator("#noRecoil").check();await mobile.locator("#noSpread").check();
 await mobile.locator("#mobileMore").tap();await mobile.locator("#watchProfileSelect").selectOption("clean");assert.equal(await mobile.locator("#viewer").getAttribute("data-hud-mode"),"clean");
 await mobile.locator("#mobileMore").tap();await mobile.locator("#watchProfileSelect").selectOption("review");assert(await mobile.locator("#noRecoil").isChecked());
 await mobile.evaluate(()=>{document.querySelector("#viewer").requestFullscreen=undefined;});
 await mobile.locator("#fullscreen").tap();await mobile.waitForFunction(()=>document.querySelector("#viewer").classList.contains("immersive"));const full=await mobile.locator("#canvas3d").boundingBox();assert(full.width>=568&&full.height>=320);await mobile.locator("#fullscreen").tap();await mobile.waitForFunction(()=>!document.querySelector("#viewer").classList.contains("immersive"));
 await mobile.close();assert.deepEqual(errors,[]);console.log("PASS responsive DPR3 POV, 4 layouts and usable controls sheet");
}finally{await browser.close();}
