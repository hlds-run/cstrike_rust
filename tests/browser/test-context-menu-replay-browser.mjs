import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on("pageerror",e=>errors.push(e.message));
// 2D real entity frames: avoid fetching unrelated models, maps and music.
await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
try{
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
 assert(await page.locator("#viewer").getAttribute("data-profile")==="match");
 await page.evaluate(()=>document.querySelector("#viewer").requestFullscreen=undefined);
 await page.locator("#fullscreen").click();await page.waitForFunction(()=>document.querySelector("#viewer").classList.contains("immersive"));
 await page.mouse.move(900,400);
 await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",null,{timeout:8000});
 const root=page.locator("#replayContextMenu"),ring=root.locator(".replay-context-ring"),list=root.locator(".replay-context-list");
 const open=async(x=900,y=400)=>{await page.mouse.click(x,y,{button:"right"});await root.waitFor({state:"visible"});};
 const act=async(name)=>root.locator(`[data-action="${name}"]`).filter({visible:true}).click();
 await open();assert(await ring.isVisible());assert(await ring.locator('[data-action="xray"]').isDisabled(),"2D X-ray disabled");
 await page.waitForTimeout(3000);assert(await root.isVisible(),"Menu survives idle");assert.equal(await page.locator("#viewer").getAttribute("data-controls-idle"),"false");
 await act("speed");await act("speed-.125");assert.equal(await page.locator("#speed").inputValue(),".125");
 await open();await act("play");await page.waitForFunction(()=>document.querySelector("#play").getAttribute("aria-label")==="Pause");
 await open();await act("play");await page.waitForFunction(()=>document.querySelector("#play").getAttribute("aria-label")==="Play");
 await open();await act("review");await act("profile-review");assert.equal(await page.locator("#viewer").getAttribute("data-profile"),"review");
 await open();await act("review");await act("loop");await act("reviewLoopA");assert.match(await page.locator("#reviewLoopStatus").textContent(),/A 00:/);
 await open();await act("layers");await act("layer-controls");await page.waitForSelector("#control-page-layers",{state:"visible"});
 await page.keyboard.press("Escape");assert(await page.locator("#viewer").evaluate(e=>e.classList.contains("immersive")));
 await open(3,3);let r=await ring.boundingBox();assert(r.x>=0&&r.y>=0&&r.x+r.width<=1440&&r.y+r.height<=900);
 if(process.env.RADIAL_REAL_SCREENSHOT)await page.screenshot({path:process.env.RADIAL_REAL_SCREENSHOT});
 await page.keyboard.press("Escape");assert(!(await root.isVisible()));
 await page.mouse.click(900,400);await page.mouse.move(901,400);
 await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",null,{timeout:8000});
 await open();await act("more");await act("fullscreen");await page.waitForFunction(()=>!document.querySelector("#viewer").classList.contains("immersive"));
 assert(!(await root.isVisible()));assert.deepEqual(errors,[]);
 console.log("PASS actual DEM decode and fullscreen context menu with idle, speed, playback, Review profile, A/B action, layer panel and exit");
}finally{await browser.close();}
