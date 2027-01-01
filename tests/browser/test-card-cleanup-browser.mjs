import {chromium} from "playwright";import fs from "node:fs/promises";import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const file=process.env.REPLAY_POV,base="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const replay=new Replay(await fs.readFile(file));while(!replay.step(256)){}const events=[...JSON.parse(replay.events()),...JSON.parse(replay.local_hud_events())],buy=events.find(e=>e.kind==="statusIcon"&&e.name==="buyzone"&&e.status===1),light=events.find(e=>e.kind==="flashlightBattery"&&e.battery===100&&e.time<=buy.time);assert(buy&&light);replay.free();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-webgpu","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route(base+"**",async r=>{const p=r.request().url().slice(base.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+p).catch(()=>null);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(file);await page.waitForFunction(()=>!document.querySelector("#view3").disabled&&document.querySelector("#mapname").textContent==="de_dust2",null,{timeout:90000});
 const t=buy.time+.2;await page.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);await page.locator("#view3").click();await page.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.04,t,{timeout:90000});
 const text=await page.locator("#observedStats").textContent();assert(!/buy.?zone|Light\s+\d+%|\bADR\b/i.test(text),text);assert.equal(await page.locator("#observedStats [data-local-visual=flashlight]").count(),0);
 assert.equal(await page.locator("#radarCanvas").getAttribute("data-buy-zones"),"2","keep the new map buy zones");
 assert.deepEqual(errors,[]);console.log("PASS actual POV status receipts retained in decoder, irrelevant HUD chips omitted, map buy zones retained",buy.time,light.time,text);
}finally{await browser.close();}
