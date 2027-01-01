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

const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function seek(p,t){
 await p.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
 await p.waitForFunction(t=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-t)<.04,t,{timeout:30000});
}
async function group(p,id){
 if(!(await p.locator("#observerSettings").evaluate(e=>e.open))){
   if(await p.locator("#mobileMore").isVisible())await p.locator("#mobileMore").click();
   else await p.locator("#observerSettings>summary").click();
 }
 await p.locator("#control-tab-review").click();
 const d=p.locator('[data-review-group="'+id+'"]');
 if(!(await d.evaluate(e=>e.open)))await d.locator('summary').click();
 return d;
}
const close=p=>p.locator("#controlPanelClose").click();
try{
 const p=await newPage();
 await load(p,process.env.REPLAY_DEM,178.7,5);
 assert.equal(await p.locator("#movementTelemetry").isVisible(),false);
 assert.equal(await p.locator("#aimTelemetryPanel").isVisible(),false);
 await p.locator("#profile-review").click();
 await group(p,"movement");await p.locator("#movementTelemetryToggle").check();await close(p);
 await p.waitForFunction(()=>document.querySelector("#movementTelemetry").dataset.source==="derived"&&Number(document.querySelector("#movementTelemetry").dataset.speed)>0,null,{timeout:30000});
 assert.equal(await p.locator("#movementTelemetry").getAttribute("data-fog"),"");
 console.log("PASS HLTV movement evidence, speed =",await p.locator("#movementTelemetry").getAttribute("data-speed"));
 await group(p,"aim");await p.locator("#aimTelemetryToggle").check();await close(p);
 await p.waitForFunction(()=>+document.querySelector("#aimTelemetryPanel").dataset.samples>=2,null,{timeout:30000});
 console.log("PASS actual HLTV aim telemetry",await p.locator("#aimTelemetryPanel").getAttribute("data-source"));
 await group(p,"aim");await p.locator("#aimReferencePin").click();assert.equal(await p.locator("#aimReferenceResult").getAttribute("data-comparable"),"true");await close(p);
 await seek(p,179.1);await group(p,"aim");assert.equal(await p.locator("#aimReferenceResult").getAttribute("data-comparable"),"true");assert.match(await p.locator("#aimReferenceResult").textContent(),/Direction/);await p.locator("#aimReferenceGo").click();await close(p);await p.waitForTimeout(200);
 await seek(p,178.7);console.log("PASS real aim sample pin and comparison across seek");
 await group(p,"moments");await p.locator("#bookmarkNote").fill("review this angle");await p.locator("#bookmarkAdd").click();assert.match(await p.locator("#bookmarkStatus").textContent(),/1 saved moment/);await close(p);
 await seek(p,180.2);await group(p,"moments");assert.equal(await p.locator("#bookmarkList textarea").inputValue(),"review this angle");await p.locator(".bookmark-time").click();await close(p);
 await p.waitForFunction(()=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-178.7)<.05,null,{timeout:20000});
 console.log("PASS local note/bookmark exact seek");
 await group(p,"sound");await p.locator("#soundEvidenceFilter").selectOption("steps");await p.waitForFunction(()=>document.querySelector("#soundEvidenceRows").children.length>0,null,{timeout:30000});
 console.log("PASS actual recorded sound filter");
 await close(p);
 await seek(p,109.313);await group(p,"visibility");
 await p.waitForFunction(()=>!document.querySelector("#visibilityAnalyze").disabled,null,{timeout:30000});
 await p.locator("#visibilityAnalyze").click();await p.waitForFunction(()=>document.querySelector("#visibilityResults").querySelector(".visibility-card"),null,{timeout:30000});
 console.log("PASS real matching BSP visibility",await p.locator("#visibilityStatus").textContent());await close(p);
 await p.screenshot({path:"/tmp/review-suite-desktop.png"});
 await p.locator("#profile-clean").click();assert(!(await p.locator("#movementTelemetry").isVisible()));assert(!(await p.locator("#aimTelemetryPanel").isVisible()));assert(!(await p.locator(".review-bookmark-marker").isVisible()));
 await p.locator("#profile-review").click();assert(await p.locator("#movementTelemetry").isVisible());
 // Fullscreen RMB, nested command list, speed selection, Escape and focus.
 await p.evaluate(()=>{document.querySelector("#viewer").requestFullscreen=undefined;});
 await p.locator("#fullscreen").click();await p.waitForFunction(()=>document.querySelector("#viewer").classList.contains("immersive"));
 await p.mouse.move(700,300);await p.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",null,{timeout:6000});
 await p.mouse.click(700,300,{button:"right"});await p.locator("#replayContextMenu").waitFor({state:"visible"});assert.equal(await p.locator(".replay-context-wedge").count(),8);
 await p.screenshot({path:"/tmp/review-suite-radial.png"});
 await p.locator("#replayContextMenu [data-action=speed]:visible").click();await p.locator("#replayContextMenu [data-action='speed-.125']:visible").click();assert.equal(await p.locator("#speed").inputValue(),".125");
 await p.mouse.click(700,300,{button:"right"});await p.locator("#replayContextMenu [data-action=review]:visible").click();await p.locator("#replayContextMenu [data-action=movement]:visible").click();
 assert(await p.locator('[data-review-group="movement"]').isVisible());await close(p);
 await p.mouse.click(700,300,{button:"right"});await p.keyboard.press("Escape");assert(!(await p.locator("#replayContextMenu").isVisible()));assert(await p.locator("#viewer").evaluate(e=>e.classList.contains("immersive")));
 await p.locator("#fullscreen").click();
 console.log("PASS fullscreen idle RMB radial + nested speed/review + Escape");
 // Reopen same local recording and verify bookmark persisted.
 await p.locator("#demo").setInputFiles(process.env.REPLAY_POV);
 await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
 await group(p,"moments");assert.equal(await p.locator("#bookmarkList article").count(),0);await close(p);
 await p.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});await group(p,"moments");await p.waitForFunction(()=>document.querySelectorAll("#bookmarkList article").length===1,null,{timeout:15000});
 console.log("PASS local file bookmark isolation and reopen");await p.close();
 const mobile=await newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
 await load(mobile,process.env.REPLAY_POV,4974.084863281316,null);
 await mobile.locator("#profile-review").click();
 await group(mobile,"movement");await mobile.locator("#movementTelemetryToggle").check();await close(mobile);
 await mobile.waitForFunction(()=>document.querySelector("#movementTelemetry").dataset.source==="recorded"&&+document.querySelector("#movementTelemetry").dataset.fog>0,null,{timeout:30000});console.log("PASS actual POV FOG",await mobile.locator("#movementTelemetry").getAttribute("data-fog"));
 await group(mobile,"aim");await mobile.locator("#aimTelemetryToggle").check();await close(mobile);
 await mobile.waitForFunction(()=>+document.querySelector("#aimTelemetryPanel").dataset.samples>=2,null,{timeout:30000});
 for(const [w,h] of [[390,844],[568,320]]){
  await mobile.setViewportSize({width:w,height:h});await mobile.waitForTimeout(100);
  const a=await mobile.locator("#reviewAnalysisDock").boundingBox(),m=await mobile.locator("#movementTelemetry").boundingBox(),f=await mobile.locator(".field").boundingBox();
  if(h>w){const c=await mobile.locator(".controls").boundingBox();assert(a.y>=c.y+c.height-1&&m.y>=c.y+c.height-1,"portrait telemetry must sit outside video and transport");}
  else {assert(a.x+a.width<=f.x+f.width/2+1,"aim panel covers central crosshair");assert(m.x>=f.x+f.width/2-1,"movement panel covers central crosshair");const c=await mobile.locator(".controls").boundingBox();assert(a.y>=f.y-1&&m.y>=f.y-1&&a.y+a.height<=c.y+1&&m.y+m.height<=c.y+1,"telemetry outside visible video or over transport");}
  assert((await mobile.evaluate(()=>document.documentElement.scrollWidth))<=w+1,"horizontal overflow");
  await mobile.screenshot({path:"/tmp/review-suite-mobile-"+w+".png"});
 }
 await mobile.close();assert.deepEqual(errors,[]);console.log("PASS actual POV telemetry and mobile layout without page errors");
}finally{await browser.close();}
