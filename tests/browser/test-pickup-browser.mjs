import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const base=process.env.REPLAY_URL??"http://127.0.0.1:8796/";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:(process.env.CHROMIUM_FLAGS||"").split(" ").filter(Boolean)});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[],requests=[];page.on("pageerror",e=>errors.push(String(e.message)));
 await page.route(root+"**",async route=>{
  const name=route.request().url().slice(root.length);requests.push(name);
  if(name==="manifest.json")return route.fulfill({body:await fs.readFile("/tmp/round-outcome-assets/manifest.json"),contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*"}});
  if(!/^(?:sound\/(?:weapons|debris|player|items)\/[a-z0-9_-]+\.wav|maps\/de_train\.(?:bsp|wad))$/.test(name))return route.fulfill({status:404});
  let bytes=null;for(const dir of ["/tmp/pickup-audio-assets","/tmp/audio-quality-assets","/tmp/round-outcome-assets"])if(!bytes)bytes=await fs.readFile(dir+"/"+name).catch(()=>null);
  return route.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
 });
 await page.goto(base);
 await page.evaluate(async()=>{
  const {ReplayAudio}=await import("../../src/browser/audio/replay-audio.js");
  window.pickupStarts=[];
  const old=ReplayAudio.prototype.play;
  ReplayAudio.prototype.play=function(e,key,sample,due,speed,epoch){let n=this.started; const value=old.call(this,e,key,sample,due,speed,epoch); if(this.started>n){const v=[...this.voices].findLast(x=>x.key===key&&x.event.time===e.time);window.pickupStarts.push({path:e.path,entity:e.entity,channel:e.channel,time:e.time,due,offset:v?Math.max(0,(v.startAt-due)*speed):null,pitch:v?.source.playbackRate.value,duration:sample.buffer.duration,left:v?.left.gain.value,right:v?.right.gain.value,endAt:v?.endAt,startAt:v?.startAt});}return value;};
 });
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM??"/tmp/scoreboard-train.dem");
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,{}, {timeout:140000});
 await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
 const mark=1110.45;
 await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},mark);
 await page.locator(".player[data-slot='1']:not([disabled])").click();
 await page.waitForTimeout(500);
 await page.locator("#play").click();
 const pickupTime=1110.7509765625;
 await page.waitForFunction(t=>window.pickupStarts.some(x=>x.path==="sound/items/gunpickup2.wav"&&Math.abs(x.time-t)<.00001&&x.entity===1),pickupTime,{timeout:20000});
 await page.waitForTimeout(350);
 await page.locator("#play").click();
 const starts=await page.evaluate(()=>window.pickupStarts);
 const gun=starts.find(x=>x.path==="sound/items/gunpickup2.wav"&&Math.abs(x.time-pickupTime)<.00001&&x.entity===1);
 assert(gun&&gun.pitch===1&&gun.channel===3&&gun.offset<.03&&gun.left>.5&&gun.right>.5);
 const step=starts.find(x=>x.entity===1&&x.channel===4&&Math.abs(x.time-1110.8809814453125)<.00001);
 assert(step,"same actor movement sound near pickup retained");
 assert(gun.endAt-gun.startAt>0.6,"pickup should play full original cue, not be cut by step");
 assert(requests.includes("sound/items/gunpickup2.wav"));assert.deepEqual(errors,[]);
 console.log("PASS real Train recorded gun pickup and simultaneous footstep:",JSON.stringify({gun,step,requests:requests.filter(x=>x.includes("pickup"))}));
}finally{await browser.close();}
