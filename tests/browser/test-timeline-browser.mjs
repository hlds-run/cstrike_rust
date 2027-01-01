import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_ASSETS}=process.env;
const expected=JSON.parse(execFileSync(process.execPath,["--input-type=module","-e",`import fs from 'node:fs'; import {initSync,Replay} from './web/pkg/cstrike_web.js'; import {bombPlantMarkers,HudTimeline,replayTimelineSegments} from './web/replay-hud.js'; initSync({module:fs.readFileSync('./web/pkg/cstrike_web_bg.wasm')}); let r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){};let ev=JSON.parse(r.events()),meta=JSON.parse(r.metadata());console.log(JSON.stringify({plants:bombPlantMarkers(ev,new HudTimeline(ev).rounds),rounds:replayTimelineSegments(new HudTimeline(ev),meta.start,meta.end),start:meta.start,end:meta.end}));r.free();`],{encoding:"utf8"}));
assert(expected.plants.length>0&&expected.rounds.length>0);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
try {
 for(const width of (process.env.WIDTHS||"1440,390").split(",").map(Number)){
  const page=await browser.newPage({viewport:{width,height:width<500?740:900},hasTouch:width<500});const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/stock-assets/v1/**",async r=>{let p=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];let b=await fs.readFile(p==="manifest.json"?REPLAY_CATALOG:REPLAY_ASSETS+"/"+p).catch(()=>null);return r.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});});
  await page.goto(process.env.REPLAY_URL||"http://127.0.0.1:8782/");
  await page.locator("#demo").setInputFiles(REPLAY_DEM);
  await page.waitForFunction(n=>document.querySelectorAll(".timeline-bomb-phase").length===n,expected.plants.filter(p=>!p.postRound).length,{timeout:90000});
  assert.equal(await page.locator(".timeline-round").count(),expected.rounds.length);
  assert.equal(await page.locator(".timeline-bomb-phase").count(),expected.plants.filter(p=>!p.postRound).length);
  assert.equal(await page.locator(".bomb-marker").count(),0);
  const marker=page.locator(".timeline-bomb-phase").first(),time=Number(await marker.getAttribute("data-time"));
  assert.equal(time,expected.plants.find(p=>!p.postRound).time);assert.match(await marker.getAttribute("aria-label"),/^Bomb planted/);
  await marker.click();await page.waitForFunction(t=>Math.abs(Number(document.querySelector("#seek").value)-t)<.11,time);
  await page.locator(".controls").screenshot({path:"/tmp/replay-timeline-"+width+".png"});
  const dimensions=await page.locator("#markers").boundingBox();assert(dimensions.height>=30&&dimensions.width>200);
  assert.deepEqual(errors,[]);
  console.log("PASS segmented timeline",width,"rounds",expected.rounds.length,"bomb plants",expected.plants.length,"seek",time);
  await page.close();
 }
}finally{await browser.close();}
