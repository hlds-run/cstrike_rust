import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {preciseClock} from "../../src/browser/playback/replay-time.js";
const path=process.env.REPLAY_DEM;
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decoder=new Replay(await fs.readFile(path));while(!decoder.step(1024)){}
const meta=JSON.parse(decoder.metadata());
decoder.frame(100);
let first,second,interval,moving;
for(let probe=100;probe<200;probe+=.1){
 first=decoder.adjacent_frame_time(probe,1);second=decoder.adjacent_frame_time(first,1);interval=second-first;if(interval<=.04||interval>=.2)continue;
 const midpoint=JSON.parse(decoder.frame(first+interval/8)),a=JSON.parse(decoder.frame(first)),b=JSON.parse(decoder.frame(second));
 assert.equal(midpoint.sampleTime,first);
 moving=a.players.find(p=>{const q=b.players.find(q=>q.slot===p.slot),m=midpoint.players.find(q=>q.slot===p.slot);return q&&m&&p.origin.some((x,i)=>Math.abs(q.origin[i]-x)>1&&Math.abs(m.origin[i]-(x+(q.origin[i]-x)/8))<.001);});
 if(moving)break;
}
assert(moving,"actual subframe coordinate must interpolate");decoder.free();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-webgpu","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/stock-assets/v1/**",async r=>{const p=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];const bytes=await fs.readFile(process.env.REPLAY_ASSETS+"/"+p).catch(()=>null);return r.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.addInitScript(()=>{window.stepTrace=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...args){if(m.kind==="step")stepTrace.push(m);return post.call(this,m,...args)};});
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(path);
 await page.waitForFunction(()=>Number(document.querySelector("#seek").max)>1000&&!document.querySelector("#view3").disabled,null,{timeout:90000});
 const slider=page.locator("#seek"),set=t=>slider.evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
 const state=()=>slider.evaluate(e=>Number(e.value));const wait=t=>page.waitForFunction(t=>Math.abs(Number(document.querySelector("#seek").value)-t)<1e-6,t);
 const options=await page.locator("#speed option").allTextContents();assert.deepEqual(options,["1/8","1/4","1/2","1×","1.5×","2×","4×","8×"]);
 await set(first);await page.locator("#speed").selectOption(".125");
 // A focused speed select or timeline range must not absorb Б/Ю.
 await page.keyboard.press(".");await wait(first+interval/8);
 assert.equal(await page.locator("#timelineCursorTime").textContent(),preciseClock(first+interval/8-meta.start));
 await slider.focus();await page.keyboard.press(",");await wait(first);
 await page.locator("#speed").selectOption("1");await page.keyboard.press(".");await wait(second);
 await page.locator("#speed").selectOption(".125");await page.keyboard.down(".");
 await page.waitForTimeout(1000);await page.keyboard.up(".");await page.waitForTimeout(180);const result=await state();
 assert(result>second+interval/8&&result<second+.23,`held at 1/8: ${result-second}`);
 assert(await page.evaluate(()=>stepTrace.some(m=>m.heldDelta>0&&m.rate===.125)));
 await page.waitForTimeout(250);assert.equal(await state(),result);
 const rail=page.locator("#timelineRail"); await rail.scrollIntoViewIfNeeded();
 let box=await rail.boundingBox();await page.mouse.move(box.x+box.width*.41,box.y+box.height/2);
 const hoverText=await page.locator("#timelineCursorTime").textContent();assert(Math.abs(Number(hoverText.split(":")[0])*60+Number(hoverText.split(":")[1])-(meta.end-meta.start)*.41)<.003);
 await page.mouse.wheel(0,-550);await page.waitForFunction(()=>+document.querySelector("#timelineViewport").dataset.zoom>2);
 // Cursor timestamp must follow the actual zoomed and scrolled rail.
 const expected=await page.evaluate(({x})=>{const r=document.querySelector("#timelineRail").getBoundingClientRect(),s=document.querySelector("#seek");return (Math.min(1,Math.max(0,(x-r.left)/r.width)))*(+s.max-+s.min);},{x:box.x+box.width*.41});
 const text=await page.locator("#timelineCursorTime").textContent();assert(Math.abs(Number(text.split(":")[0])*60+Number(text.split(":")[1])-expected)<.003);
 await page.mouse.move(10,10);await page.locator("#timelineZoomReset").click();await set(100);await page.locator("#view3").click();await page.waitForFunction(()=>Number(document.querySelector("#view3d").dataset.renderedModels)>0&&!document.querySelector("#radarBox").hidden,null,{timeout:90000});
 const radar=await page.locator("#radarCanvas").evaluate(c=>{const bytes=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let transparent=0,painted=0;for(let i=3;i<bytes.length;i+=4){if(bytes[i]===0)transparent++;else if(bytes[i]>200)painted++}const s=getComputedStyle(c.parentElement);return {transparent,painted,bg:s.backgroundColor,border:s.borderTopWidth};});
 assert(radar.transparent>100&&radar.painted>100);assert.equal(radar.bg,"rgba(0, 0, 0, 0)");assert.equal(radar.border,"0px");
 await page.locator("#view3d").screenshot({path:"/tmp/transparent-radar.png"});assert.deepEqual(errors,[]);
 console.log("PASS actual HLTV", {first,second,interval,moving:moving.slot,subframe:first+interval/8,heldDelta:result-second,radar});
}finally{await browser.close();}
