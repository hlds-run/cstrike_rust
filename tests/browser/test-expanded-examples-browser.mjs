import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {examples} from "../../src/browser/playback/replay-examples.js";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const url=process.env.REPLAY_URL||"http://127.0.0.1:8782/";
const fixtureMap=new Map(process.env.EXAMPLE_FIXTURES?Object.entries(JSON.parse(await fs.readFile(process.env.EXAMPLE_FIXTURES,"utf8"))):[]);
if(process.env.EXAMPLE_OFFLINE==="1")assert(fixtureMap.size>0,"EXAMPLE_FIXTURES must map pinned URLs to local files");
const selected=examples.filter(e=>process.env.EXAMPLE_IDS?process.env.EXAMPLE_IDS.split(",").includes(e.id):e.id!=="navi-fx-dust2"&&e.id!=="kz-highblock");
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>{errors.push(e.message);console.log("PAGE ERROR",e.message)});
 await page.route(root+"**",async r=>{const p=r.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+p).catch(()=>null);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});});
 if(process.env.EXAMPLE_OFFLINE==="1")for(const [remote,local] of fixtureMap)await page.route(remote,async r=>r.fulfill({body:await fs.readFile(local),headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}));
 await page.goto(url);
 assert.equal(await page.locator(".example-open").count(),examples.length);
 await page.locator("#examplesFilter").fill("aztec");assert.equal(await page.locator(".example-card:visible").count(),1);
 await page.locator("#examplesFilter").fill("");
 await page.setViewportSize({width:390,height:844});assert(await page.locator("#examplesList").evaluate(e=>e.scrollWidth<=e.clientWidth));
 await page.screenshot({path:"/tmp/expanded-examples-mobile.png"});
 await page.setViewportSize({width:1280,height:800});
 for(const e of selected){
   const got=[];const handle=r=>{if(r.url()===e.demo.url||r.url()===e.bsp?.url)got.push([r.url(),r.status()]);};page.on("response",handle);
   const started=Date.now();await page.goto(new URL("?example="+e.id+"&paused=1",url).href);
   await page.waitForFunction(map=>document.querySelector("#mapname").textContent===map&&document.querySelector("#view3d").dataset.cameraPose&&document.querySelector("#view3d").dataset.backend,e.map,{timeout:150000});
   const pose=JSON.parse(await page.locator("#view3d").getAttribute("data-camera-pose")),clock=Number(await page.locator("#view3d").getAttribute("data-replay-frame-time"));
   assert(pose.origin.every(Number.isFinite)&&pose.angles.every(Number.isFinite));if(e.id==="f0rest-nuke-2022")assert(!pose.recorded,"HLTV camera should use observed player");else assert(pose.recorded,"POV camera should use recorded refdef");
   if(Number.isFinite(e.startAt))assert(Math.abs(clock-e.startAt)<.2,"exact selected cue "+e.id+" "+clock+" vs "+e.startAt);
   assert(got.some(([u,s])=>u===e.demo.url&&s===200),"original example request "+e.id);
   console.log("PASS",e.id,"map",e.map,"frame",clock,"backend",await page.locator("#view3d").getAttribute("data-backend"),"status",await page.locator("#status").textContent(),"ms",Date.now()-started);
   if(e.id==="dust2-2x2-pov"||e.id==="aztec-public"||e.id==="assault-awp")await page.screenshot({path:"/tmp/example-"+e.id+".png"});
   page.off("response",handle);
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
