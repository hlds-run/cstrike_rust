import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import path from "node:path";
const run=promisify(execFile),root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/",cache=process.env.REPLAY_ASSETS;
const manifest=JSON.parse(await fs.readFile(cache+"/manifest.json")),pending=new Map();
async function asset(key){
 if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;
 const dest=path.join(cache,key);try{return await fs.readFile(dest);}catch{}
 if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run("curl",["-fsSL","--max-time","30","--retry","1",root+key,"-o",dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null;}})());
 return pending.get(key);
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-dev-shm-usage"]});
const errors=[];
async function open(url,opts={}){
 const p=await browser.newPage({viewport:{width:1280,height:800},...opts});p.on("pageerror",e=>{errors.push(e.message);console.error("PAGE ERROR",e.stack||e.message);});
 await p.addInitScript(()=>{
  window.counts={raf:0,decode:0,render:0,draw2d:0};
  const raf=window.requestAnimationFrame;window.requestAnimationFrame=function(fn){window.counts.raf++;return raf.call(this,fn);};
  const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(msg,...args){if(msg.kind==="frame")window.counts.decode++;if(msg.kind==="render")window.counts.render++;return post.call(this,msg,...args);};
  const clear=CanvasRenderingContext2D.prototype.clearRect;CanvasRenderingContext2D.prototype.clearRect=function(...args){if(this.canvas.id==="canvas")window.counts.draw2d++;return clear.apply(this,args);};
  const get=Object.getOwnPropertyDescriptor(Document.prototype,"hidden").get;
  Object.defineProperty(document,"hidden",{get(){return window.simulatedHidden??get.call(document);}});
  window.simulateHidden=value=>{window.simulatedHidden=value;document.dispatchEvent(new Event("visibilitychange"));};
  Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.report=text;}}});
 });
 await p.route(root+"**",async r=>{const key=r.request().url().slice(root.length),body=key==="manifest.json"?await fs.readFile(cache+"/manifest.json"):await asset(key);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await p.goto(url);await p.locator("#demo").setInputFiles(process.env.REPLAY_DEM);await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:60000});
 await p.locator("#fpsLimit").evaluate(e=>{e.value="30";e.dispatchEvent(new Event("change",{bubbles:true}));});
 return p;
}
const totals=p=>p.evaluate(()=>({...window.counts}));
const time=p=>p.locator("#seek").evaluate(e=>+e.value);
const difference=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,b[k]-a[k]]));
async function measure(p,ms){const a=await totals(p);await p.waitForTimeout(ms);return difference(a,await totals(p));}
async function pausedIdle(p){
 // An outstanding model download may legitimately invalidate a still scene.
 // Wait for a full quiet window, not just for the first camera pose.
 await p.waitForTimeout(600);
 for(let i=0;i<8;i++){const c=await measure(p,1600);if(!c.raf&&!c.decode&&!c.render&&!c.draw2d)return c;if(i===7)return c;}
}
async function start(p){await p.locator("#play").click();await p.waitForTimeout(500);}
async function stop(p){await p.locator("#play").click();await p.waitForTimeout(300);}
async function active2d(p){await start(p);const c=await measure(p,2300);await stop(p);return c;}
async function selectPerformance(p){
 const toggle=p.locator("#performanceToggle");assert(await toggle.isHidden());
 if(await p.locator("#mobileMore").isVisible())await p.locator("#mobileMore").click();else await p.locator("#observerSettings>summary").click();
 if(await p.locator("#control-tab-settings").isVisible())await p.locator("#control-tab-settings").click();
 if(!await toggle.isVisible())await p.locator("details.layout-group").filter({hasText:"Display"}).first().locator("summary").click();
 await toggle.check();await p.locator("#controlPanelClose").click();await p.waitForSelector("#performancePanel");
}
try{
 if(process.env.BASELINE_URL){
 const old=await open(process.env.BASELINE_URL);await old.waitForTimeout(1000);
 console.log("BASELINE 2D explicit 30 cap active (2.3 s):",await active2d(old));
 console.log("BASELINE 2D idle (1.6 s):",await pausedIdle(old));
 await old.close();
 }
 const p=await open(process.env.REPLAY_URL);assert(await p.locator("#performancePanel").isHidden());
 await selectPerformance(p);
 const before=await active2d(p);console.log("MODIFIED 2D explicit 30 cap active (2.3 s):",before);assert(before.decode<=74);
 const idle2d=await pausedIdle(p);console.log("MODIFIED 2D idle (1.6 s):",idle2d);assert.equal(idle2d.draw2d,0);assert.equal(idle2d.decode,0);assert.equal(idle2d.raf,0);
 assert.equal(await p.locator("[data-perf=fps]").textContent(),"0");
 await p.locator(".field").hover({position:{x:400,y:150}});await p.waitForTimeout(250);const once=await totals(p);await p.waitForTimeout(900);assert.equal((await totals(p)).draw2d,once.draw2d);
 const seekTime=await time(p);await p.keyboard.press("ArrowRight");await p.waitForTimeout(300);assert((await time(p))>seekTime+4.9);
 await start(p);await p.evaluate(()=>simulateHidden(true));const hiddenTime=await time(p);await p.waitForTimeout(300);const hidden=await measure(p,1000);assert.equal(await time(p),hiddenTime);assert.equal(hidden.decode,0);assert.equal(hidden.draw2d,0);assert.equal(hidden.raf,0);assert(await p.locator("#performancePanel").isHidden());await p.evaluate(()=>simulateHidden(false));await p.waitForTimeout(350);assert((await time(p))>hiddenTime);await stop(p);console.log("PASS hidden 2D retains playback intent and clock, no work",hidden);
 const backend=process.env.BACKEND||"webgl2";
 await p.locator("#gpuBackend").evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event("change",{bubbles:true}));},backend);
 await p.locator("#view3").click();await p.waitForFunction(()=>document.querySelector("#view3d").dataset.cameraPose,null,{timeout:90000});await p.waitForTimeout(2500);
 console.log("backend",await p.locator("[data-perf=backend]").textContent(),"thread",await p.locator("#view3d").getAttribute("data-thread"));
 let paused=await pausedIdle(p);console.log("MODIFIED 3D settled idle (1.6 s):",paused);assert.equal(paused.render,0);assert.equal(paused.decode,0);assert.equal(paused.raf,0);
 assert.equal(await p.locator("[data-perf=fps]").textContent(),"0");
 let last=await p.locator("#view3d").getAttribute("data-replay-frame-time");await p.keyboard.press("ArrowRight");
 await p.waitForFunction(t=>Number(document.querySelector("#view3d").dataset.replayFrameTime)>Number(t)+4.9,last);
 await p.locator("#freeCameraToggle").evaluate(e=>e.click());await p.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").directorSource==="freeCamera");
 const origin=await p.locator("#view3d").evaluate(e=>JSON.parse(e.dataset.cameraPose).origin);
 await p.keyboard.down("w");await p.waitForTimeout(500);await p.keyboard.up("w");
 await p.waitForFunction(old=>Math.hypot(...JSON.parse(document.querySelector("#view3d").dataset.cameraPose).origin.map((v,i)=>v-old[i]))>2,origin);
 await p.keyboard.press("o");
 const oldSize=+(await p.locator("#view3d").getAttribute("data-render-width"));await p.setViewportSize({width:1100,height:760});
 await p.waitForFunction(old=>+document.querySelector("#view3d").dataset.renderWidth!==old,oldSize);
 assert.notEqual(await p.locator("[data-perf=viewport]").textContent(),"—");
 await p.locator(".perf-copy").click();assert.match(await p.evaluate(()=>window.report),/GPU duration: Not measured/);
 assert.match(await p.evaluate(()=>window.report),/DEM input size: \d/);
 await p.screenshot({path:"/tmp/performance-"+backend+".png"});
 await start(p);const active3d=await measure(p,2000);await p.evaluate(()=>simulateHidden(true));const ht=await time(p);await p.waitForTimeout(500);const hidden3d=await measure(p,1000);assert.equal(await time(p),ht);assert.equal(hidden3d.decode,0);assert.equal(hidden3d.render,0);assert.equal(hidden3d.raf,0);await p.evaluate(()=>simulateHidden(false));await p.waitForTimeout(350);assert((await time(p))>ht);await stop(p);
 console.log("3D active (2s)",active3d,"hidden",hidden3d);
 await p.locator("#profile-clean").click();assert(await p.locator("#performancePanel").isHidden());await p.locator("#profile-match").click();assert(await p.locator("#performancePanel").isVisible());
 // Verify the panel stays outside the reticle lane even at phone sizes.
 await p.setViewportSize({width:390,height:844});await p.waitForTimeout(300);
 let r=await p.locator("#performancePanel").boundingBox(),field=await p.locator(".field").boundingBox();assert(r.width<=field.width*.51&&r.x>=field.x+field.width*.49);await p.screenshot({path:"/tmp/performance-mobile.png"});
 await p.locator(".perf-close").click();assert(await p.locator("#performancePanel").isHidden());
 assert.deepEqual(errors,[]);console.log("PASS performance panel, truthful report, Clean profile, immediate seek/free camera/resize, zero settled idle and hidden work.");
}finally{await browser.close();}
