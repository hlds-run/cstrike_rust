import {chromium} from "playwright";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {clampContextBox,radialSector} from "../../src/browser/ui/replay-context-menu.js";
assert.deepEqual(clampContextBox(20,10,352,352,{left:8,right:984,top:8,bottom:684}),{left:8,top:8});
assert.deepEqual(clampContextBox(999,999,352,352,{left:8,right:984,top:8,bottom:684}),{left:632,top:332});
assert.equal(new Set(Array.from({length:8},(_,i)=>radialSector(i))).size,8);
const base=new URL("./",import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage({viewport:{width:1200,height:800}});
const errors=[];page.on("pageerror",e=>errors.push(e.message));
const html=`<!DOCTYPE html><html><head><link rel="stylesheet" href="/replay-context-menu.css"><style>
html,body{margin:0;background:#121b24;color:white;font:14px system-ui}
#viewer{position:absolute;inset:0;overflow:hidden}
.field{position:absolute;inset:0;background:linear-gradient(120deg,#5d695b,#354450 55%,#414b3f)}
canvas{width:100%;height:100%}
.controls{position:absolute;bottom:0;background:#161c25;padding:10px;width:100%;z-index:16}
#observerSettings{display:inline}
</style></head><body><main id="viewer" class="immersive" data-camera-mode="in-eye" data-profile="match">
<div class="field"><canvas id="canvas3d"></canvas><div id="radarBox"><button id="native-button">Native</button></div></div>
<div class="controls"><button id="play" aria-label="Play">Play</button><button id="prev">Prev</button><button id="next">Next</button><button id="xrayToggle" aria-pressed="false">X-ray</button><button id="directorAuto" hidden disabled>Director</button><button id="chase">Camera</button>
<button id="profile-review">Review</button><button id="profile-match" aria-pressed=true>Match</button><button id="profile-clean">Clean</button>
<input type=checkbox id="aimHistoryToggle"><input type=checkbox id="soundEspToggle">
<select id="speed"><option value=".125">1/8</option><option value="1" selected>1×</option><option value="2">2×</option></select>
<select id="radarSize"><option>auto</option><option>off</option></select>
<button id="fullscreen">Exit</button><button id="native-fullscreen">Native fullscreen</button><details id="observerSettings"><summary>Settings</summary><button id="control-tab-watch">Watch</button><button id="control-tab-review">Review</button><button id="control-tab-layers">Layers</button><button id="control-tab-settings">Settings</button></details>
</div></main><script type=module>
import {createReplayContextMenu} from '/replay-context-menu.js';
const get=id=>document.getElementById(id); const v=get('viewer');
window.receipts={opens:0,closes:0,next:0,previous:0,drag:0,camera:[],speed:[],controls:[]};
get("next").onclick=()=>receipts.next++;
get("prev").onclick=()=>receipts.previous++;
get("play").onclick=()=>get("play").setAttribute("aria-label",get("play").getAttribute("aria-label")==="Play"?"Pause":"Play");
get("xrayToggle").onclick=()=>get("xrayToggle").setAttribute("aria-pressed",String(get("xrayToggle").getAttribute("aria-pressed")!=="true"));
get("speed").onchange=()=>receipts.speed.push(get("speed").value);
get("canvas3d").addEventListener("pointerdown",()=>receipts.drag++);
get("fullscreen").onclick=()=>v.classList.remove("immersive");
get("native-fullscreen").onclick=()=>v.requestFullscreen();
window.menu=createReplayContextMenu({viewer:v,ready:()=>!window.notReady,blocked:()=>!!window.blocked,fullscreenActive:()=>v.classList.contains("immersive")||document.fullscreenElement===v,
onOpen:()=>receipts.opens++,onClose:()=>receipts.closes++,
actions:{setCamera:mode=>{v.dataset.cameraMode=mode;receipts.camera.push(mode);},canChase:()=>false,openControls:x=>receipts.controls.push(x)}});
</script></body></html>`;
await page.route("http://replay.invalid/**",async route=>{
 const pathname=new URL(route.request().url()).pathname;
 if(pathname==="/")return route.fulfill({body:html,contentType:"text/html"});
 if(pathname==="/replay-context-menu.js"||pathname==="/replay-context-menu.css")return route.fulfill({body:await readFile(new URL(pathname.slice(1),base)),contentType:pathname.endsWith(".js")?"text/javascript":"text/css"});
 return route.fulfill({status:404});
});
try {
 await page.goto("http://replay.invalid/");await page.waitForFunction(()=>window.menu);
 const root=page.locator("#replayContextMenu"),ring=root.locator(".replay-context-ring"),list=root.locator(".replay-context-list");
 const open=async(x=600,y=380)=>{await page.mouse.click(x,y,{button:"right"});await root.waitFor({state:"visible"});};
 const act=async(name)=>root.locator(`[data-action="${name}"]`).filter({visible:true}).click();
 await open();assert(await ring.isVisible());assert.equal(await ring.locator(".replay-context-wedge").count(),8);
 assert.equal(await page.evaluate(()=>receipts.drag),0,"RMB prevented from starting free-camera drag");
 await act("play");assert(!(await root.isVisible()));assert.equal(await page.locator("#play").getAttribute("aria-label"),"Pause");
 await open();assert.equal(await ring.locator('[data-action=play]').getAttribute("aria-label"),"Pause");
 await act("speed");assert(await list.isVisible());await act("speed-.125");assert.deepEqual(await page.evaluate(()=>receipts.speed),[".125"]);
 await open();await act("camera");assert(await list.locator('[data-action=chase-camera]').isDisabled());assert(await list.locator('[data-action=directorAuto]').isDisabled());await act("free-camera");assert.deepEqual(await page.evaluate(()=>receipts.camera),["free"]);
 await open();await act("xray");assert.equal(await page.locator("#xrayToggle").getAttribute("aria-pressed"),"true");
 await open(2,2);
 let r=await ring.boundingBox();assert(r.x>=0&&r.y>=0&&r.x+r.width<=1200&&r.y+r.height<=800);
 await page.screenshot({path:process.env.RADIAL_SCREENSHOT||"/tmp/replay-radial-test.png"});
 await act("more");assert(await list.isVisible());await act("view");await act("profile");await act("back");await act("back");await act("layers");await act("layer-controls");assert.deepEqual(await page.evaluate(()=>receipts.controls),["layers"]);
 await open();await page.keyboard.press("Escape");assert(!(await root.isVisible()));assert(await page.evaluate(()=>document.querySelector("#viewer").classList.contains("immersive")));
 await page.locator("#viewer").focus();await page.keyboard.press("Shift+F10");assert(await list.isVisible());
 await page.keyboard.press("Home");assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),"playback");
 await page.keyboard.press("Enter");assert(await list.locator('[data-action=play]').isVisible());
 await page.keyboard.press("Escape");
 await open();await page.mouse.click(15,400);assert(!(await root.isVisible()));
 await page.evaluate(()=>document.querySelector("#viewer").classList.remove("immersive"));
 await page.mouse.click(600,380,{button:"right"});assert(!(await root.isVisible()));assert.equal(await page.evaluate(()=>receipts.drag),1,"Outside fullscreen preserves camera RMB");
 await page.evaluate(()=>document.querySelector("#viewer").classList.add("immersive"));
 await page.evaluate(()=>window.blocked=true);await page.mouse.click(600,380,{button:"right"});assert(!(await root.isVisible()));
 await page.evaluate(()=>window.blocked=false);
 await page.setViewportSize({width:568,height:280});await open(560,50);assert(await list.isVisible());assert(!(await ring.isVisible()));r=await list.boundingBox();assert(r.x>=0&&r.y>=0&&r.x+r.width<=568&&r.y+r.height<=280);
 await page.evaluate(()=>document.querySelector("#viewer").classList.remove("immersive"));await root.waitFor({state:"hidden"});
 await page.setViewportSize({width:1200,height:800});
 await page.locator("#native-fullscreen").click();
 await page.waitForFunction(()=>document.fullscreenElement?.id==="viewer");
 await open();assert(await ring.isVisible());
 await page.evaluate(()=>document.exitFullscreen());await root.waitFor({state:"hidden"});
 assert.deepEqual(errors,[]);
 console.log("PASS radial controls, nested menu, live button state, disabled capabilities, free camera RMB reservation, keyboard, edge placement, narrow fullscreen, dismissal");
}finally{await browser.close();}
