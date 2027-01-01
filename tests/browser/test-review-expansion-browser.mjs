import {chromium} from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
const errors=[];
async function group(page,id){
 if(!(await page.locator("#observerSettings").evaluate(e=>e.open))){
  if(await page.locator("#mobileMore").isVisible())await page.locator("#mobileMore").click();else await page.locator("#observerSettings>summary").click();
 }
 await page.locator("#control-tab-review").click();
 const d=page.locator('[data-review-group="'+id+'"]');if(!(await d.evaluate(e=>e.open)))await d.locator("summary").click();
}
const close=p=>p.locator("#controlPanelClose").click();
try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3,acceptDownloads:true});
 page.on("pageerror",e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.wakeRequests=0;window.wakeReleases=0;
  Object.defineProperty(navigator,"wakeLock",{value:{request:async type=>{if(type!=="screen")throw Error("bad wake type");window.wakeRequests++;const s=new EventTarget();s.released=false;s.release=async()=>{if(s.released)return;s.released=true;window.wakeReleases++;s.dispatchEvent(new Event("release"));};window.testSentinel=s;return s;}}});
 });
 await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
 assert.equal(await page.evaluate(()=>wakeRequests),0);
 await page.locator("#play").tap();
 await page.waitForFunction(()=>document.querySelector("#wakeLockStatus").dataset.state==="active");
 assert.equal(await page.evaluate(()=>wakeRequests),1);
 await page.evaluate(()=>{document.querySelector("#viewer").requestFullscreen=undefined;});
 await page.locator("#fullscreen").tap();await page.waitForFunction(()=>document.querySelector("#viewer").classList.contains("immersive"));
 await page.waitForTimeout(3000);assert.equal(await page.evaluate(()=>wakeReleases),0,"idle controls must not release screen");
 const cdp=await page.context().newCDPSession(page);
 const field=await page.locator(".field").boundingBox(),x=Math.round(field.x+field.width*.5),y=Math.round(field.y+field.height*.4);
 // A real emulated touch drag must not open the menu.
 await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
 await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:x+35,y}]});
 await page.waitForTimeout(650);
 await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
 assert(!(await page.locator("#replayContextMenu").isVisible()),"drag is not a long press");
 await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
 await page.waitForTimeout(750);
 await page.locator("#replayContextMenu").waitFor({state:"visible"});
 await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
 await page.locator("#replayContextMenu [data-action=dismiss]:visible").tap();
 assert(!(await page.locator("#replayContextMenu").isVisible()));console.log("PASS fullscreen long press, drag exclusion, real menu tap");

 await page.evaluate(()=>document.querySelector("#viewer").dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"touch"})));
 await page.locator("#fullscreen").tap();
 assert.equal(await page.evaluate(()=>wakeRequests),1,"fullscreen exit does not duplicate lock");
 await page.locator("#play").tap();await page.waitForFunction(()=>document.querySelector("#wakeLockStatus").dataset.state==="idle");assert.equal(await page.evaluate(()=>wakeReleases),1);
 await page.locator("#mobileMore").tap();await page.locator("#control-tab-settings").tap();assert(await page.locator("#keepScreenAwake").isChecked());await page.locator("#keepScreenAwake").uncheck();await close(page);
 await page.locator("#play").tap();await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>wakeRequests),1);await page.locator("#play").tap();
 await page.locator("#mobileMore").tap();await page.locator("#control-tab-settings").tap();await page.locator("#keepScreenAwake").check();await close(page);
 console.log("PASS actual demo playback wake lock lifecycle in mobile normal/fullscreen, option default and opt-out");
 await page.locator("#profile-review").tap();await group(page,"find");
 await page.waitForFunction(()=>document.querySelectorAll(".review-moment-row").length>0);
 const highlights=await page.locator("#reviewMomentStatus").textContent();console.log("Highlights",highlights);
 await page.locator("#reviewMomentKind").selectOption("headshot");
 assert((await page.locator(".review-moment-row").count())>0);const detail=await page.locator(".review-moment-row small").allTextContents();assert(detail.every(x=>x.includes("Headshot")));
 await page.locator("#reviewMomentKind").selectOption("multi");const multi=await page.locator(".review-moment-row").count();assert(multi>0);console.log("Multi-kill results",await page.locator("#reviewMomentStatus").textContent());
 await page.locator("#reviewMomentKind").selectOption("burst");assert((await page.locator(".review-moment-row").count())>0);console.log("Fire burst groups",await page.locator("#reviewMomentStatus").textContent());
 await page.locator("#reviewMomentKind").selectOption("fire");assert((await page.locator(".review-moment-row").count())>0);
 const download=page.waitForEvent("download");await page.locator("#reviewMomentExport").click();const d=await download;const data=JSON.parse(await fs.readFile(await d.path(),"utf8"));assert(data.events.length>0&&data.events.every(r=>r.kind==="fire"));console.log("PASS fire receipt export",data.events.length);
 await page.locator("#reviewMomentKind").selectOption("kill");
 const first=page.locator(".review-moment-row").first(),time=Number(await first.getAttribute("data-time"));await first.locator(".review-moment-loop").click();
 assert(Math.abs(Number(await page.locator("#seek").inputValue())-Math.max(Number(await page.locator("#seek").getAttribute("min")),time-2))<.001);
 await group(page,"moments");await page.locator("#bookmarkNote").fill("Test review evidence");await page.locator("#bookmarkAdd").click();const promised=page.waitForEvent("download");await page.locator("#bookmarkExportMarkdown").click();const md=await promised;assert.match(await fs.readFile(await md.path(),"utf8"),/Test review evidence/);
 const j=page.waitForEvent("download");await page.locator("#bookmarkExportJson").click();const json=JSON.parse(await fs.readFile(await (await j).path(),"utf8"));assert.equal(json.moments.length,1);assert(json.repeatInterval);assert.equal(json.moments[0].publicLink,null);
 await close(page);await group(page,"find");await page.locator("#reviewMomentKind").selectOption("headshot");await page.locator('[data-review-group="find"] summary').scrollIntoViewIfNeeded();await page.screenshot({path:"/tmp/review-find-mobile.png"});assert((await page.evaluate(()=>document.documentElement.scrollWidth))<=391);
 await close(page);await page.locator("#demo").setInputFiles(process.env.REPLAY_POV);await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});await group(page,"moments");assert.equal(await page.locator("#bookmarkList article").count(),0);
 assert.deepEqual(errors,[]);await page.close();
 // Check actual platform API, separate from the deterministic mock above.
 const native=await browser.newPage();await native.goto(process.env.REPLAY_URL);const platform=await native.evaluate(async()=>{if(!navigator.wakeLock)return "unsupported";try{const s=await navigator.wakeLock.request("screen");const active=!s.released;await s.release();return active&&s.released?"granted/released":"not active";}catch(e){return e.name;}});
 console.log("Native headless wake lock API:",platform);await native.close();
 console.log("PASS real HLTV and POV review search, filter, loop, JSON/Markdown download and demo isolation");
}finally{await browser.close();}
