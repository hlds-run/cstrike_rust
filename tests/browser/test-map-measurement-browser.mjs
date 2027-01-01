import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);
 await page.locator("#demo").setInputFiles(process.env.REPLAY_KZ);
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
 await page.locator("#bsp").setInputFiles(process.env.REPLAY_KZ_BSP);
 await page.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:90000});
 await page.locator("#seek").evaluate(e=>{e.value=711.7;e.dispatchEvent(new Event("input",{bubbles:true}));});
 await page.locator("#gpuBackend").evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});
 await page.locator("#view3").click();
 await page.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-711.7)<.05,null,{timeout:120000});
 await page.locator("#profile-review").click();
 await page.keyboard.press("o");
 await page.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").directorSource==="freeCamera");
 await page.locator("#observerSettings>summary").click();await page.locator("#control-tab-review").click();
 const g=page.locator("details[data-review-group=measure]");if(!(await g.evaluate(e=>e.open)))await g.locator("summary").click();
 await page.locator("#measureMapOpen").click();
 await page.locator("#mapMeasure").waitFor();
 const bytes=Array.from(await fs.readFile(process.env.REPLAY_KZ_BSP));
 const picks=await page.evaluate(async data=>{
  const {createMeasurementWorld,cameraRay,measurementDistance}=await import("../../src/browser/radar/replay-measurement.js");
  const world=createMeasurementWorld(new Uint8Array(data)),camera=JSON.parse(document.querySelector("#view3d").dataset.cameraPose),r=document.querySelector("#canvas3d").getBoundingClientRect();
  const pts=[];
  for(let y=.30;y<.68;y+=.06)for(let x=.30;x<.80;x+=.06){const xx=r.width*x,yy=r.height*y;if(document.elementFromPoint(r.x+xx,r.y+yy)?.id!=="canvas3d")continue;const hit=world.ray(camera.origin,cameraRay(camera,xx,yy,r.width,r.height));if(hit)pts.push({x:r.x+xx,y:r.y+yy,hit});}
  let pairs=null;for(const a of pts)for(const b of pts){if(measurementDistance(a.hit.point,b.hit.point).distance<30)continue;const n=world.perpendicular(a.hit.point,b.hit);if(n&&n.distance>10){pairs={a,b,n};break;}}
  return pairs;
 },bytes);
 assert(picks,"need real visible surface pair with perpendicular");
 const click=p=>page.mouse.click(p.x,p.y);
 const get=()=>page.locator("#hudUnderlay").evaluate(e=>JSON.parse(e.dataset.measurement||"null"));
 const verify=async(expected)=>{await page.waitForFunction(m=>{const d=JSON.parse(document.querySelector("#hudUnderlay").dataset.measurement||"null");return !!d?.metrics&&Math.abs(d.metrics.distance-m)<.05},expected);};
 await click(picks.a);await page.waitForFunction(()=>!!JSON.parse(document.querySelector("#hudUnderlay").dataset.measurement||"null")?.a);
 await click(picks.b);const expected=Math.hypot(...picks.a.hit.point.map((v,i)=>v-picks.b.hit.point[i]));await verify(expected);
 const first=await get();assert.equal(first.mode,"points");
 await page.screenshot({path:"/tmp/map-measurement-points.png"});
 await page.locator("[data-measure-mode=normal]").click();await click(picks.b);await verify(picks.n.distance);
 const second=await get();assert.equal(second.mode,"normal");assert(Math.abs(second.metrics.distance-expected)>0.01);
 await page.screenshot({path:"/tmp/map-measurement-perpendicular.png"});
 // Camera drag must not replace the two anchors; paused measurement stays fixed.
 const box=await page.locator("#canvas3d").boundingBox();await page.mouse.move(box.x+box.width*.7,box.y+box.height*.45);await page.mouse.down();await page.mouse.move(box.x+box.width*.7+40,box.y+box.height*.45+10,{steps:5});await page.mouse.up();
 await page.waitForTimeout(300);assert.deepEqual(await get(),second);
 await page.locator("#fullscreen").click();await page.waitForFunction(()=>document.fullscreenElement===document.querySelector("#viewer")||document.querySelector("#viewer").classList.contains("immersive"));
 await page.waitForTimeout(300);assert(await page.locator("#mapMeasure").isVisible());assert.deepEqual(await get(),second);
 await page.locator("#fullscreen").click();await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector("#viewer").classList.contains("immersive"));
 await page.keyboard.press("Escape");assert(await page.locator("#mapMeasure").isHidden());assert.equal(await page.locator("#viewer").getAttribute("data-camera-mode"),"free");
 await page.keyboard.press("Escape");await page.waitForFunction(()=>document.querySelector("#viewer").dataset.cameraMode!=="free");
 assert.deepEqual(errors,[]);console.log("PASS real KZ free camera surface picks, "+expected.toFixed(2)+" u, perpendicular "+picks.n.distance.toFixed(2)+" u, drag, escape, no page errors");
}finally{await browser.close();}
