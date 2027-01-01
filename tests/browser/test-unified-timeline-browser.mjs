import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline,replayTimelineSegments,bombPlantMarkers} from "../../src/browser/hud/replay-hud.js";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const url=process.env.REPLAY_URL,assets=process.env.REPLAY_ASSETS;assert(url&&assets);
const near=(a,b,tol=1)=>assert(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
async function state(page){
 return page.evaluate(()=>{
  const v=document.querySelector("#timelineViewport"),rail=document.querySelector("#timelineRail"),r=document.querySelector("#seek"),markers=document.querySelector("#markers"),head=document.querySelector("#timelinePlayhead");
  const box=e=>e.getBoundingClientRect().toJSON();
  return {zoom:+v.dataset.zoom,scroll:v.scrollLeft,view:box(v),rail:box(rail),marks:box(markers),input:box(r),head:box(head),
   time:+r.value,min:+r.min,max:+r.max,aria:r.getAttribute("aria-valuetext"),doc:document.documentElement.scrollWidth,w:innerWidth,hasSecondTrack:getComputedStyle(r).opacity!=="0"||getComputedStyle(r).position!=="absolute"};
 });
}
function verifyHead(s){
 assert(!s.hasSecondTrack);near(s.rail.x,s.marks.x,.1);near(s.rail.y,s.marks.y,.1);near(s.rail.width,s.marks.width,.1);near(s.rail.height,s.marks.height,.1);
 near(s.rail.x,s.input.x,.1);near(s.rail.y,s.input.y,.1);near(s.rail.width,s.input.width,.1);near(s.rail.height,s.input.height,.1);near(s.head.height,s.rail.height,.1);
 near(s.head.x+s.head.width/2,s.rail.x+s.rail.width*(s.time-s.min)/(s.max-s.min),1);assert(s.doc<=s.w+1);assert(s.aria);
}
const expectedAt=(s,x)=>s.min+(s.max-s.min)*Math.max(0,Math.min(1,(x-s.rail.x)/s.rail.width));
async function seekWait(page,expected,tol=.5){await page.waitForFunction(([expected,tol])=>Math.abs(+document.querySelector("#seek").value-expected)<=tol,[expected,tol],{timeout:10000});const s=await state(page);verifyHead(s);return s;}
async function point(page,s,f=.4){
 const y=s.rail.y+4;
 // Prefer an ordinary round/blank span so plant-click shortcut is not hit.
 for(let i=0;i<20;i++){const ratio=(f+i*.031)%1,x=s.view.x+Math.max(2,Math.min(s.view.width-2,s.view.width*ratio));let hit=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest("button.timeline-bomb-phase")!==null,[x,y]);if(!hit)return [x,y];}
 throw Error("No non-bomb rail point");
}
async function load(page,file,expected){
 await page.route(root+"**",async route=>{const p=route.request().url().slice(root.length),body=await fs.readFile(assets+"/"+p).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.addInitScript(()=>{window.replayMessages=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==="load")this.addEventListener("message",e=>{if(e.data.kind==="loaded")window.replayMessages.push("loaded")});return post.call(this,m,...a);};});
 await page.goto(url);await page.locator("#demo").setInputFiles(file);
 await page.waitForFunction(n=>window.replayMessages.includes("loaded")&&document.querySelectorAll(".timeline-round").length===n&&+document.querySelector("#seek").max>1000,expected.length,{timeout:180000});
 await page.locator("#timelineViewport").scrollIntoViewIfNeeded();
}
function decode(file){
 return fs.readFile(file).then(raw=>{const r=new Replay(raw);while(!r.step(1024)){};const meta=JSON.parse(r.metadata()),tl=new HudTimeline(JSON.parse(r.events()));const rounds=replayTimelineSegments(tl,meta.start,meta.end),plants=bombPlantMarkers(tl.events,tl.rounds).filter(p=>!p.postRound);r.free();return {rounds,plants,meta};});
}
async function verifyColors(page,expected){
 const observed=await page.locator(".timeline-round").evaluateAll(rows=>rows.map(r=>({result:r.dataset.result,label:r.textContent,reason:r.dataset.reason,background:getComputedStyle(r).backgroundImage,border:getComputedStyle(r).borderBottomColor,icon:!!r.querySelector("svg")})));
 assert.equal(observed.length,expected.length);
 for(let i=0;i<observed.length;i++){const r=observed[i],e=expected[i];assert.equal(r.result,e.result||"unknown");assert.equal(r.label,e.number===null?"–":String(e.number));assert.equal(r.reason,e.reason??"pending");assert.equal(r.icon,!!e.result);assert.match(r.background,/linear-gradient.*rgba/);if(r.result==="CT")assert.equal(r.border,"rgb(118, 188, 233)");else if(r.result==="TERRORIST")assert.equal(r.border,"rgb(233, 173, 82)");else assert.equal(r.border,"rgb(97, 114, 134)");}
 assert.equal(await page.locator(".bomb-marker").count(),0);
}
try{
 const selected=process.env.REPLAY_TESTS?.split(",")||["dust-desktop","dust-mobile","train-desktop"],cache=new Map();
 for(const [name,file,w,h,dpr] of [
  ["dust-desktop",process.env.REPLAY_DUST2,1440,900,1],
  ["dust-mobile",process.env.REPLAY_DUST2,390,844,3],
  ["train-desktop",process.env.REPLAY_TRAIN,1440,900,1],
 ]){
  if(!selected.includes(name))continue;
  if(!cache.has(file))cache.set(file,await decode(file));const data=cache.get(file);
  const page=await browser.newPage({viewport:{width:w,height:h},hasTouch:dpr>1,deviceScaleFactor:dpr,isMobile:dpr>1}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await load(page,file,data.rounds);await verifyColors(page,data.rounds);
  let s=await state(page);verifyHead(s);const v=page.locator("#timelineViewport");assert.equal(s.zoom,1);
  // Real click/tap directly in the unified marker rail, using its absolute extent.
  let [x,y]=await point(page,s,.37),target=expectedAt(s,x);
  if(dpr===1)await page.mouse.click(x,y);else await page.touchscreen.tap(x,y);
  s=await seekWait(page,target,Math.max(.5,(s.max-s.min)/s.rail.width*1.5));
  // Real drag scrubs the same rail; pointer capture survives crossing other marks.
  [x,y]=await point(page,s,.14);let end=s.view.x+s.view.width*.72;target=expectedAt(s,end);
  if(dpr===1){await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(end,y+5,{steps:10});await page.mouse.up();}
  else{
   const cdp=await page.context().newCDPSession(page);
   await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y,id:1}]});
   for(let i=1;i<=5;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:x+(end-x)*i/5,y:y+4,id:1}]});
   await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  }
  s=await seekWait(page,target,Math.max(.5,(s.max-s.min)/s.rail.width*1.5));
  // The actual bomb plant button still seeks its exact recorded start.
  const bomb=page.locator(".timeline-bomb-phase").first();if(await bomb.count()){
    const at=Number(await bomb.getAttribute("data-time")),b=await bomb.boundingBox();await bomb.click({position:{x:b.width/2,y:2}});s=await seekWait(page,at,.001);
  }
  const clockBefore=s.time,anchorX=s.view.x+s.view.width*.63,anchor=(anchorX-s.rail.x)/s.rail.width;
  // Wheel/trackpad and native touch pinch zoom/pan without seeking.
  if(dpr===1){await page.mouse.move(anchorX,s.view.y+8);await page.mouse.wheel(0,-550);}
  else{
   const cdp=await page.context().newCDPSession(page),y=s.view.y+10,p=s.view.x+s.view.width*.5;
   await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:p-25,y,id:1},{x:p+25,y,id:2}]});
   for(let i=1;i<=4;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:p-25-i*12,y,id:1},{x:p+25+i*12,y,id:2}]});
   await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  }
  await page.waitForFunction(()=>+document.querySelector("#timelineViewport").dataset.zoom>2,null,{timeout:10000});
  let z=await state(page);assert.equal(z.time,clockBefore);verifyHead(z);
  if(dpr===1){
    near((anchorX-z.rail.x)/z.rail.width,anchor,.004);
    // Chromium trackpad pinch (ctrl+wheel) and Safari's gesture event path.
    const previous=z.zoom;
    await v.dispatchEvent("wheel",{ctrlKey:true,deltaY:-110,deltaX:0,clientX:anchorX,bubbles:true,cancelable:true});
    z=await state(page);assert(z.zoom>previous);assert.equal(z.time,clockBefore);near((anchorX-z.rail.x)/z.rail.width,anchor,.004);
    const beforeGesture=z.zoom;
    await v.evaluate((el,clientX)=>{
      for(const [type,scale] of [["gesturestart",1],["gesturechange",1.3],["gestureend",1.3]]){
        const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{scale,clientX});el.dispatchEvent(e);
      }
    },anchorX);
    z=await state(page);assert(z.zoom>beforeGesture);assert.equal(z.time,clockBefore);near((anchorX-z.rail.x)/z.rail.width,anchor,.004);
  }
  const oldScroll=z.scroll;
  if(dpr===1)await v.dispatchEvent("wheel",{deltaX:70,deltaY:1,bubbles:true,cancelable:true,clientX:anchorX});
  else{
   const cdp=await page.context().newCDPSession(page),y=z.view.y+10,p=z.view.x+z.view.width*.5;
   await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:p-30,y,id:1},{x:p+30,y,id:2}]});
   await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:p-80,y,id:1},{x:p-20,y,id:2}]});
   await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  }
  z=await state(page);assert.equal(z.time,clockBefore);assert(z.scroll>oldScroll+20);verifyHead(z);
  // Exact click on the visible zoomed section, not the full viewport.
  [x,y]=await point(page,z,.46);target=expectedAt(z,x);
  if(dpr===1)await page.mouse.click(x,y);else await page.touchscreen.tap(x,y);
  z=await seekWait(page,target,Math.max(.5,(z.max-z.min)/z.rail.width*1.5));
  await page.locator("#timelineZoomReset").click();s=await state(page);assert.equal(s.zoom,1);assert.equal(s.scroll,0);verifyHead(s);
  // Accessible real native range keeps its existing keyboard input.
  if(dpr===1){const before=s.time;await page.locator("#seek").focus();await page.keyboard.press("ArrowRight");s=await state(page);assert(s.time>before);verifyHead(s);
   await v.focus();await page.keyboard.press("+");assert((await state(page)).zoom>1);await page.keyboard.press("0");assert.equal((await state(page)).zoom,1);
  }
  await page.locator("#timelineRail").screenshot({path:`/tmp/unified-timeline-${name}.png`});
  if(name==="dust-desktop"){
    // Fullscreen idle must not hide the rail during a held scrub. Pointer
    // motion away then restores normal idle fade and subsequent mouse wake.
    await page.locator("#fullscreen").click();
    await page.waitForFunction(()=>document.fullscreenElement?.id==="viewer"||document.querySelector("#viewer").classList.contains("immersive"));
    s=await state(page);[x,y]=await point(page,s,.29);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+8,y,{steps:2});await page.waitForTimeout(2800);
    assert.equal(await page.locator("#viewer").getAttribute("data-controls-idle"),"false");
    await page.mouse.up();const field=await page.locator(".field").boundingBox();await page.mouse.move(field.x+field.width*.5,field.y+field.height*.5);
    await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",null,{timeout:10000});
    assert(await page.locator(".controls").evaluate(c=>c.inert));await page.mouse.move(field.x+field.width*.55,field.y+field.height*.45);
    await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="false");
    assert(!(await page.locator(".controls").evaluate(c=>c.inert)));
    await page.locator("#fullscreen").click();await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector("#viewer").classList.contains("immersive"));
  }
  assert.deepEqual(errors,[]);console.log("PASS",name,"single rail, exact click/drag, exact bomb jump, zoom/pan, playhead, colors, accessible range",data.rounds.length);
  await page.close();
 }
}finally{await browser.close();}
