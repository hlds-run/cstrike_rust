import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline,replayTimelineSegments} from "../../src/browser/hud/replay-hud.js";
import {roundOutcomeTitle} from "../../src/browser/ui/replay-ui.js";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
try {
 for(const [name,file] of [["fastcup",process.env.REPLAY_FASTCUP],["dust2",process.env.REPLAY_DUST2]]){
  assert(file);
  const replay=new Replay(await fs.readFile(file));while(!replay.step(1024)){};const meta=JSON.parse(replay.metadata()),tl=new HudTimeline(JSON.parse(replay.events())),expected=replayTimelineSegments(tl,meta.start,meta.end);replay.free();
  const reasons=Object.fromEntries([...new Set(expected.map(x=>x.reason??"pending"))].map(k=>[k,expected.filter(x=>(x.reason??"pending")===k).length]));
  if(name==="fastcup")assert.deepEqual(reasons,{unknown:1,elimination:32,"bomb-defused":2});
  else assert.deepEqual(reasons,{elimination:30,unknown:4,"bomb-defused":3,"bomb-exploded":2,draw:1,"time-expired":1,pending:1});
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async route=>{const path=route.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+path).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:path==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
  await page.addInitScript(()=>{window.replayMessages=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==="load")this.addEventListener("message",e=>{const d=e.data;if(d.kind==="loaded")window.replayMessages.push(d.kind);});return post.call(this,m,...a);};});
  await page.goto(process.env.REPLAY_URL);
  await page.locator("#demo").setInputFiles(file);
  await page.waitForFunction(n=>window.replayMessages.includes("loaded")&&document.querySelectorAll(".timeline-round").length===n,expected.length,{timeout:180000});
  const rail=await page.locator(".timeline-round").evaluateAll(rows=>rows.map(r=>({reason:r.dataset.reason,title:r.dataset.title,aria:r.getAttribute("aria-label"),text:r.textContent,icon:!!r.querySelector("svg"),result:r.dataset.result})));
  assert.deepEqual(rail,expected.map(r=>({reason:r.reason??"pending",title:roundOutcomeTitle(r),aria:roundOutcomeTitle(r),text:r.number===null?"–":String(r.number),icon:!!r.result,result:r.result||"unknown"})));
  const last=expected.filter(r=>r.result&&r.number!=null).at(-1);assert(last);
  await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},last.end+.1);
  // Opening score at the selected time must not mutate the visible roster/HP.
  await page.waitForFunction(()=>document.querySelectorAll(".player").length>=5,null,{timeout:30000}).catch(()=>{});
  const before=await page.locator("#scoreCT,#scoreT").allTextContents();
  await page.locator("#scoreboardToggle").click();
  const chips=await page.locator("#scoreboardRounds button").evaluateAll(rows=>rows.map(r=>({reason:r.dataset.reason,text:r.textContent,title:r.title,aria:r.getAttribute("aria-label"),icon:!!r.querySelector("svg"),className:r.className})));
  const restart=tl.events.findLast(e=>e.kind==="roundOutcome"&&e.result==="RESTART"&&e.time<=last.end+.1)?.time??-Infinity;
  assert.deepEqual(chips,expected.filter(r=>r.result&&r.number!=null&&r.end<=last.end+.1&&r.end>restart).map(r=>({reason:r.reason,text:String(r.number),title:roundOutcomeTitle(r),aria:roundOutcomeTitle(r),icon:true,className:r.result==="CT"?"ct":r.result==="TERRORIST"?"t":"draw"})));
  assert.deepEqual(await page.locator("#scoreCT,#scoreT").allTextContents(),before);
  await page.locator("#scoreboard").screenshot({path:"/tmp/round-outcome-"+name+"-scoreboard-desktop.png"});
  await page.locator("#scoreboardClose").click();
  await page.locator(".controls").screenshot({path:"/tmp/round-outcome-"+name+"-timeline-desktop.png"});
  const visibleWide=await page.locator(".timeline-round .round-outcome-icon").evaluateAll(icons=>icons.filter(svg=>getComputedStyle(svg).display!=="none"&&getComputedStyle(svg.parentElement).visibility!=="hidden").length);
  assert(visibleWide>0,"at least one wide interval displays an icon");
  await page.setViewportSize({width:390,height:844});
  const narrow=await page.locator(".timeline-round").evaluateAll(rows=>rows.filter(r=>r.clientWidth<=36&&r.querySelector("svg")).map(r=>getComputedStyle(r.querySelector("svg")).display));
  assert(narrow.length>0&&narrow.every(x=>x==="none"),"narrow segments must hide the glyph");
  await page.locator(".controls").screenshot({path:"/tmp/round-outcome-"+name+"-timeline-mobile.png"});
  await page.locator("#scoreboardToggle").click();assert.equal(await page.locator("#scoreboardRounds svg").count(),chips.length);
  await page.locator("#scoreboard").screenshot({path:"/tmp/round-outcome-"+name+"-scoreboard-mobile.png"});
  assert.deepEqual(errors,[]);
  console.log("PASS",name,meta.frames,"timeline and scoreboard reason parity",reasons,"desktop visible glyphs",visibleWide,"mobile hidden glyphs",narrow.length);
  await page.close();
 }
}finally{await browser.close();}
