import fs from "node:fs/promises";import assert from "node:assert/strict";import {chromium} from "playwright";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";import {HudTimeline,replayTimelineSegments,buildBombTimeline,roundEventSummary} from "../../src/browser/hud/replay-hud.js";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const file=process.env.REPLAY_DEMO,decoder=new Replay(await fs.readFile(file));while(!decoder.step(1024)){}
const meta=JSON.parse(decoder.metadata()),events=JSON.parse(decoder.events()),sounds=JSON.parse(decoder.sound_events()),tl=new HudTimeline(events),rounds=replayTimelineSegments(tl,meta.start,meta.end),idx=buildBombTimeline(tl,sounds),infos=rounds.map((r,i)=>roundEventSummary(tl,r,idx,i===0));decoder.free();
const index=infos.findIndex(s=>s.round.number>=2&&s.scores.ct!==null&&s.kills>=4&&s.rows.some(x=>x.kind==="plant"));
assert(index>=0);const expected=infos[index];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route(root+"**",async route=>{const key=route.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+key).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(file);
 await page.waitForFunction(n=>!document.querySelector("#protocolToggle").disabled&&document.querySelectorAll(".timeline-round").length===n,rounds.length,{timeout:180000});
 await page.locator("#view2").click();
 const round=page.locator(".timeline-round").nth(index),tooltip=page.locator("#roundPreview");
 const initial=await page.locator("#seek").inputValue(),rect=await round.boundingBox();assert(rect&&rect.width>2);
 const cy=rect.y+Math.min(7,rect.height/2),cx=rect.x+rect.width/2;
 // Sweep across rounds: no summary may appear during scrubbing or transient hover.
 for(let i=0;i<8;i++){await page.mouse.move(cx-100+i*12,cy);await page.waitForTimeout(100);assert(await tooltip.isHidden(),"sweeping hover stays clear");}
 await page.mouse.move(cx,cy);await page.waitForTimeout(300);assert(await tooltip.isHidden(),"dwell not reached");
 await page.mouse.move(cx+1,cy+1); // tiny tremor does not restart dwell
 await tooltip.waitFor({state:"visible",timeout:1000});assert.equal(await tooltip.getAttribute("data-round"),String(expected.round.number));assert.equal(await tooltip.locator(".round-preview-score").textContent(),expected.scores.ct+":"+expected.scores.t);
 assert.equal(await tooltip.locator('[data-kind="kill"]').count(),expected.kills);
 assert.deepEqual(await tooltip.locator('[data-kind="kill"]').evaluateAll(els=>els.map(e=>({time:+e.dataset.time,names:[...e.querySelectorAll(".round-preview-name")].map(x=>x.textContent),hs:!!e.querySelector(".headshot")}))),expected.rows.filter(x=>x.kind==="kill").map(x=>({time:x.time,names:[x.killerName,x.victimName],hs:x.headshot})));
 assert.equal(await tooltip.locator('[data-kind="plant"]').count(),1);
 assert.equal(await page.locator("#seek").inputValue(),initial,"hover must not seek");
 assert(await tooltip.locator(".round-preview-weapon svg use").count()>0);
 const box=await tooltip.boundingBox();assert(box&&box.x>=0&&box.x+box.width<=1440&&box.y>=0&&box.y+box.height<rect.y+3);
 await page.locator("#viewer").screenshot({path:"/tmp/round-preview-desktop.png"});
 const click=tooltip.locator('[data-kind="kill"]').first(),target=+await click.getAttribute("data-time");
 await click.click();await page.waitForFunction(t=>Math.abs(+document.querySelector("#seek").value-t)<.1,target);assert(await tooltip.isHidden());
 // Cancel pending hover when the mouse exits before dwell.
 await page.mouse.move(cx,cy);await page.waitForTimeout(180);await page.mouse.move(cx,cy-100);await page.waitForTimeout(650);assert(await tooltip.isHidden());
 // Wheel zoom/pan cancels both a pending and a visible popup.
 await page.mouse.move(cx,cy);await page.waitForTimeout(160);await page.mouse.wheel(0,-90);
 await page.waitForTimeout(650);assert(await tooltip.isHidden());
 await page.locator("#timelineZoomReset").click();await page.waitForTimeout(150);
 const resetRect=await round.boundingBox();await page.mouse.move(resetRect.x+resetRect.width/2,resetRect.y+Math.min(7,resetRect.height/2));await tooltip.waitFor({state:"visible",timeout:2000});await page.mouse.wheel(0,-90);
 await page.waitForFunction(()=>+document.querySelector("#timelineViewport").dataset.zoom>1);assert(await tooltip.isHidden());
 await page.locator("#timelineZoomReset").click();
 // Long press on touch opens a pinned card without changing playback time.
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);
 const mobile=await round.boundingBox(),old=await page.locator("#seek").inputValue();
 const x=mobile.x+mobile.width/2,y=mobile.y+mobile.height/2;
 await page.locator("#timelineRail").evaluate((el,{x,y})=>el.dispatchEvent(new PointerEvent("pointerdown",{pointerId:8,pointerType:"touch",button:0,buttons:1,clientX:x,clientY:y,bubbles:true,cancelable:true})),{x,y});
 await tooltip.waitFor({state:"visible"});await page.locator("#timelineRail").evaluate((el,{x,y})=>el.dispatchEvent(new PointerEvent("pointerup",{pointerId:8,pointerType:"touch",button:0,buttons:0,clientX:x,clientY:y,bubbles:true,cancelable:true})),{x,y});
 assert.equal(await tooltip.getAttribute("data-round"),String(expected.round.number));assert.equal(await page.locator("#seek").inputValue(),old);
 const mb=await tooltip.boundingBox();assert(mb&&mb.x>=0&&mb.x+mb.width<=390.5&&mb.y>=0&&mb.y+mb.height<=844);
 await page.screenshot({path:"/tmp/round-preview-mobile.png"});
 await page.keyboard.press("Escape");assert(await tooltip.isHidden());
 await page.setViewportSize({width:1440,height:900});await page.locator("#fullscreen").click();
 await page.waitForFunction(()=>document.fullscreenElement===document.querySelector("#viewer")||document.querySelector("#viewer").classList.contains("immersive"));
 await page.mouse.move(700,300);await page.waitForTimeout(300);
 const fr=await round.boundingBox(),ft=await page.locator("#seek").inputValue();await page.mouse.move(fr.x+fr.width/2,fr.y+5);await tooltip.waitFor({state:"visible"});assert.equal(await page.locator("#seek").inputValue(),ft);
 const fb=await tooltip.boundingBox();assert(fb&&fb.y>=0&&fb.y+fb.height<=fr.y+3);await page.screenshot({path:"/tmp/round-preview-fullscreen.png"});await page.keyboard.press("Escape");assert(await tooltip.isHidden());
 assert.deepEqual(errors,[]);
 console.log("PASS actual round popup",meta.map,expected.round.number,expected.kills,expected.scores,"hover no seek, exact click seek, zoom, touch long press, compact viewport");
}finally{await browser.close();}
