import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
import {examples,findExample} from "../../src/browser/playback/replay-examples.js";

const ids=(process.env.EXAMPLE_IDS||"kz-highblock-meel,bhop-goldbhop-topoviygus,bhop-goldbhop-lsd,kz-drewbie-longjumps").split(",");
const base=process.env.REPLAY_URL||"http://127.0.0.1:8795/";
const fixtures=process.env.EXAMPLE_FIXTURES?JSON.parse(await fs.readFile(process.env.EXAMPLE_FIXTURES,"utf8")):{};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
try {
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[],responses=[];
 page.on("pageerror",error=>errors.push(error.message));
 page.on("response",response=>responses.push([response.url(),response.status()]));
 if(process.env.EXAMPLE_OFFLINE==="1"){
  assert(Object.keys(fixtures).length);
  for(const [remote,local] of Object.entries(fixtures))await page.route(remote,async route=>route.fulfill({body:await fs.readFile(local),contentType:"application/octet-stream",headers:{"Access-Control-Allow-Origin":"*"}}));
 }
 await page.goto(base);
 assert.equal(await page.locator(".example-open").count(),examples.length);
 for(const id of ids){
  const example=findExample(id);
  assert(example);
  await page.goto(new URL("?example="+id+"&paused=1",base).href);
  await page.waitForFunction(map=>document.querySelector("#mapname").textContent===map&&document.querySelector("#view3d").dataset.cameraPose&&document.querySelector("#view3d").dataset.backend,example.map,{timeout:180000});
  const viewport=page.locator("#view3d");
  const pose=JSON.parse(await viewport.getAttribute("data-camera-pose"));
  assert(pose.recorded&&pose.origin.every(Number.isFinite));
  assert(Math.abs(Number(await viewport.getAttribute("data-replay-frame-time"))-example.startAt)<.5);
  assert((await page.locator("#status").textContent()).includes("CRC matches"));
  assert(responses.some(([url,status])=>url===new URL(example.demo.url,base).href&&status===200),"original DEM archive response");
  assert(responses.some(([url,status])=>url===example.bsp.url&&status===200),"matching BSP response");
  console.log("PASS",id,example.map,await viewport.getAttribute("data-backend"),await page.locator("#status").textContent());
 }
 await page.setViewportSize({width:390,height:844});
 assert(await page.locator("#examplesList").evaluate(e=>e.scrollWidth<=e.clientWidth));
 assert.deepEqual(errors,[]);
} finally { await browser.close(); }
