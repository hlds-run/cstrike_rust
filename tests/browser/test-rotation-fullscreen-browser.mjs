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
async function open(opts){
 const page=await browser.newPage(opts);page.on("pageerror",e=>errors.push(e.message));
 await page.route(root+"**",async r=>{const key=r.request().url().slice(root.length),body=key==="manifest.json"?await fs.readFile(cache+"/manifest.json"):await asset(key);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.goto(process.env.REPLAY_URL);await page.waitForSelector("#profileSwitch");return page;
}
const orientation=async(cdp,landscape,angle=0)=>{const [w,h]=landscape?[844,390]:[390,844];await cdp.send("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:3,mobile:true,screenWidth:w,screenHeight:h,screenOrientation:{type:landscape?(angle===270?"landscapeSecondary":"landscapePrimary"):"portraitPrimary",angle:landscape?(angle||90):0}});};
const full=page=>page.evaluate(()=>document.fullscreenElement===document.querySelector("#viewer")||document.querySelector("#viewer").classList.contains("immersive"));
const waitFull=(p,v)=>p.waitForFunction(v=>(document.fullscreenElement===document.querySelector("#viewer")||document.querySelector("#viewer").classList.contains("immersive"))===v,v,{timeout:10000});
async function seek(p,t){await p.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);}
async function load(p,file){await p.locator("#demo").setInputFiles(file);await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});}
async function wakeControls(p){await p.locator(".field").evaluate(e=>e.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"touch"})));}
try{
 const p=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
 const cdp=await p.context().newCDPSession(p);
 await orientation(cdp,false);await p.evaluate(()=>{window.nativeAttempts=0;document.querySelector("#viewer").requestFullscreen=async()=>{nativeAttempts++;throw Error("denied by browser");};});
 // No recording: rotation doesn't hijack file selection or examples.
 await orientation(cdp,true);await p.waitForTimeout(300);assert(!(await full(p)));
 await orientation(cdp,false);await load(p,process.env.REPLAY_DEM);await seek(p,178.7);
 assert(!(await full(p)));
 // A keyboard-like viewport change without changing physical screen
 // orientation must not trigger the rotate behavior.
 await cdp.send("Emulation.setDeviceMetricsOverride",{width:390,height:250,deviceScaleFactor:3,mobile:true,screenWidth:390,screenHeight:844,screenOrientation:{type:"portraitPrimary",angle:0}});
 await p.waitForTimeout(200);assert(!(await full(p)),"viewport-only orientation must not trigger fullscreen");await orientation(cdp,false);
 const t0=Number(await p.locator("#seek").inputValue());
 await p.locator("#play").tap();await orientation(cdp,true);await waitFull(p,true);
 assert.equal(await p.locator("#viewer").evaluate(e=>e.classList.contains("immersive")),true);
 assert.equal(await p.evaluate(()=>nativeAttempts),1,"attempt native fullscreen during orientation event");
 await p.waitForTimeout(300);assert(Number(await p.locator("#seek").inputValue())>t0,"playback continues");
 let box=await p.locator(".field").boundingBox();assert(box.width>=843&&box.height>=389,JSON.stringify(box));
 await orientation(cdp,false);await waitFull(p,false);
 assert.equal(await p.locator("#play").getAttribute("aria-label"),"Pause");await p.locator("#play").tap();
 const paused=Number(await p.locator("#seek").inputValue());
 await orientation(cdp,true);await waitFull(p,true);await p.waitForTimeout(200);assert.equal(Number(await p.locator("#seek").inputValue()),paused);
 await wakeControls(p);await p.locator("#fullscreen").tap();await waitFull(p,false);
 await orientation(cdp,true,270);await p.waitForTimeout(350);assert(!(await full(p)),"manual exit is respected across opposite landscape");
 await orientation(cdp,false);await orientation(cdp,true);await waitFull(p,true);
 await orientation(cdp,false);await waitFull(p,false);
 console.log("PASS real HLTV mobile rotation, viewport filling fallback, playback/pause retention and manual exit");
 // Native manual fullscreen should stay in the user's control.
 await p.locator("#fullscreen").tap();await waitFull(p,true);await orientation(cdp,true);await orientation(cdp,false);await p.waitForTimeout(200);assert(await full(p),"manual fullscreen not auto exited");
 await wakeControls(p);await p.locator("#fullscreen").tap();await waitFull(p,false);
 // Explicit display opt-out.
 await p.locator("#mobileMore").tap();await p.locator("#control-tab-settings").tap();assert(await p.locator("#autoRotateFullscreen").isChecked());await p.locator("#autoRotateFullscreen").uncheck();assert.equal(await p.evaluate(()=>localStorage.getItem("replay-lab:fullscreen-on-rotation")),"false");await p.locator("#controlPanelClose").tap();
 await orientation(cdp,true);await p.waitForTimeout(350);assert(!(await full(p)));
 await orientation(cdp,false);await p.locator("#mobileMore").tap();await p.locator("#control-tab-settings").tap();await p.locator("#autoRotateFullscreen").check();await p.locator("#controlPanelClose").tap();
 // Actual 3D POV, paused, landscape and return. Native browser orientation
 // grant is platform-dependent; keep the explicit fallback deterministic.
 await load(p,process.env.REPLAY_POV);
 await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:150000});await seek(p,4974.084863281316);
 await p.locator("#gpuBackend").evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});
 await p.locator("#view3").tap();await p.waitForFunction(()=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-4974.084863281316)<.04,null,{timeout:120000});
 const poseOf=async()=>{const v=JSON.parse(await p.locator("#view3d").getAttribute("data-camera-pose"));return {origin:v.origin,angles:v.angles,firstPersonPlayer:v.firstPersonPlayer,fov:v.fov,projectionFov:v.projectionFov,viewportZoom:v.viewportZoom};};
 const pose=await poseOf();
 await orientation(cdp,true);await waitFull(p,true);await p.waitForTimeout(200);
 box=await p.locator("#canvas3d").boundingBox();assert(box.width>=843&&box.height>=389,JSON.stringify(box));
 assert.deepEqual(await poseOf(),pose);
 await orientation(cdp,false);await waitFull(p,false);await p.waitForTimeout(200);
 assert.deepEqual(await poseOf(),pose);
 console.log("PASS real 3D POV landscape fullscreen, same paused camera and exact clock, return to portrait");
 // Exercise the browser's real native API while it has a trusted gesture.
 await p.evaluate(()=>{delete document.querySelector("#viewer").requestFullscreen;});
 await p.locator(".field").tap({position:{x:140,y:65}});await orientation(cdp,true);await waitFull(p,true);await p.waitForTimeout(500);
 const native=await p.evaluate(()=>document.fullscreenElement===document.querySelector("#viewer"));
 console.log("Native rotation request:",native?"granted":"browser used immersive fallback");
 if(native)assert(!(await p.locator("#viewer").evaluate(e=>e.classList.contains("immersive"))),"native fullscreen must remove CSS fallback");
 await orientation(cdp,false);await waitFull(p,false);
 await p.close();
 const desktop=await open({viewport:{width:1440,height:900}});await load(desktop,process.env.REPLAY_DEM);await desktop.setViewportSize({width:390,height:844});await desktop.setViewportSize({width:844,height:390});await desktop.waitForTimeout(300);assert(!(await full(desktop)),"desktop resize must not start immersive mode");
 await desktop.close();assert.deepEqual(errors,[]);console.log("PASS desktop isolation and no page errors");
}finally{await browser.close();}
