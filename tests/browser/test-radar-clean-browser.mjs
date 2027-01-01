import {chromium} from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {bombPlantMarkers,HudTimeline,replayTimelineSegments} from "../../src/browser/hud/replay-hud.js";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
let dem=await fs.readFile(process.env.REPLAY_DEM),replay=new Replay(dem);
while(!replay.step(256)){}
let ev=JSON.parse(replay.events()),meta=JSON.parse(replay.metadata()),tl=new HudTimeline(ev),plants=bombPlantMarkers(ev,tl.rounds).filter(p=>!p.postRound),rs=replayTimelineSegments(tl,meta.start,meta.end);
replay.free();console.log({plants,rounds:rs.length});assert(plants.length>0);
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:(process.env.CHROMIUM_FLAGS||"").split(" ").filter(Boolean)});
try{
 for(const [w,h,dpr] of [[390,844,3],[844,390,3],[1440,900,1]]){
  const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:dpr,hasTouch:w<1000,isMobile:w<1000});const errors=[];
  p.on("pageerror",e=>errors.push(e.message));await p.route("**/navi-vs-fx-iem5eu-third-1101231211-de_dust2.dem",r=>r.fulfill({body:dem,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}));
  await p.goto(new URL("?example=navi-fx-dust2&paused=1",process.env.REPLAY_URL||"http://127.0.0.1:8782/").href);
  await p.waitForFunction(()=>Number(document.querySelector("#view3d").dataset.renderedModels)>1,{}, {timeout:140000});
  await p.waitForFunction(n=>document.querySelectorAll(".timeline-bomb-phase").length===n,plants.length,{timeout:90000});
  assert.equal(await p.locator(".radarCaption,.bomb-marker").count(),0);
  assert.equal(await p.locator("#radarSize").inputValue(),"auto");assert.equal(await p.locator("#radarBox").isVisible(),w>=1000);assert.equal(await p.locator(".timeline-round").count(),rs.length);
  const marker=p.locator(".timeline-bomb-phase").first(),time=Number(await marker.getAttribute("data-time"));assert.equal(time,plants[0].time);
  // Keyboard activation too, without position-dependent diamonds.
  await marker.click({position:{x:1,y:2}});await p.waitForFunction(t=>Math.abs(Number(document.querySelector("#seek").value)-t)<.11,time);
  await marker.focus();await p.keyboard.press("Enter");
  await p.locator("#viewer").screenshot({path:"/tmp/radar-clean-"+w+".png"});
  // Optional large radar is still available.
  await p.locator("#observerSettings summary").click();await p.locator("#radarSize").selectOption("large");assert(await p.locator("#radarBox").isVisible());
  await p.locator("#radarSize").selectOption("off");await p.locator("#observerSettings summary").click();assert(!await p.locator("#radarBox").isVisible());
  await p.locator("#observerSettings summary").click();await p.locator("#radarSize").selectOption("auto");await p.locator("#observerSettings summary").click();assert.equal(await p.locator("#radarBox").isVisible(),w>=1000);
  if(w>=1000){
    await p.keyboard.press("b");assert(!await p.locator("#radarBox").isVisible());
    await p.keyboard.press("b");assert(await p.locator("#radarBox").isVisible());
    await p.locator("#observerSettings summary").click();await p.locator("#radarSize").selectOption("auto");await p.locator("#observerSettings summary").click();
    await p.setViewportSize({width:844,height:390});await p.waitForFunction(()=>document.querySelector("#radarBox").hidden);
    await p.setViewportSize({width:w,height:h});await p.waitForFunction(()=>!document.querySelector("#radarBox").hidden);
  }
  assert.deepEqual(errors,[]);console.log("PASS",w,h,dpr,"rounds",rs.length,"bomb phases",plants.length,"seek",time);
  await p.close();
 }
}finally{await b.close()}
