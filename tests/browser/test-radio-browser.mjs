import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const base=process.env.REPLAY_URL??"http://127.0.0.1:8797/";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??"/usr/bin/chromium",args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const fixtures=process.argv.slice(2);
try{
 for(const f of fixtures){
  const decoded=JSON.parse((await fs.readFile("/tmp/radio-recordings.log","utf8")).split("\n").find(x=>x.startsWith("{")&&JSON.parse(x).f===f));
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[],requests=[];page.on("pageerror",e=>errors.push(String(e.message)));
  await page.route(root+"**",async route=>{
   const name=route.request().url().slice(root.length);requests.push(name);
   if(name==="manifest.json")return route.fulfill({body:await fs.readFile("/tmp/radio-assets/manifest.json"),contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*"}});
   if(!/^(?:sound\/radio\/[a-z0-9_-]+\.wav|maps\/de_(?:dust2|train)\.(?:bsp|wad))$/.test(name))return route.fulfill({status:404});
   const bytes=await fs.readFile("/tmp/radio-assets/"+name).catch(()=>null);
   return route.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await page.goto(base);
  await page.evaluate(async()=>{
    const {ReplayAudio}=await import("../../src/browser/audio/replay-audio.js");window.radioStarts=[];
    const old=ReplayAudio.prototype.play;
    ReplayAudio.prototype.play=function(e,key,sample,due,speed,epoch,resume){
      const n=this.started; const value=old.call(this,e,key,sample,due,speed,epoch,resume);
      if(this.started>n&&e.source==="recordedRadio"){
        const v=[...this.voices].findLast(x=>x.key===key&&x.event.time===e.time);
        window.radioStarts.push({path:e.path,sender:e.sender,time:e.time,due,pitch:v?.source.playbackRate.value,duration:sample.buffer.duration,left:v?.left.gain.value,right:v?.right.gain.value,endAt:v?.endAt,startAt:v?.startAt,loop:v?.source.loop,sampleRate:sample.buffer.sampleRate});
      }
      window.liveRadio=()=>[...this.voices].filter(v=>v.event.source==="recordedRadio").length;
      return value;
    };
  });
  await page.locator("#demo").setInputFiles(f);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,{}, {timeout:140000});
  await page.locator("#view2").click();
  const cues=decoded.meta.hltv?[decoded.first.find(e=>e.path.endsWith("terwin.wav")),decoded.first.find(e=>e.path.endsWith("ctwin.wav"))].filter(Boolean):[decoded.fire].filter(Boolean);
  for(const cue of cues){
   const t=cue.time-0.65;
   await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},t);
   await page.waitForTimeout(500);
   await page.locator("#play").click();
   await page.waitForFunction(c=>window.radioStarts.some(x=>x.path===c.path&&x.time===c.time),cue,{timeout:20000});
   const event=await page.evaluate(c=>window.radioStarts.find(x=>x.path===c.path&&x.time===c.time),cue);
   assert(event.pitch===cue.pitch/100&&event.left===event.right&&event.left>0.9&&event.duration>0.5&&event.loop===false);
   assert(event.sampleRate>=44100);
   assert(requests.includes(event.path));
   await page.locator("#play").click();assert.equal(await page.evaluate(()=>window.liveRadio()),0);
   console.log("PASS actual replay radio",JSON.stringify(event));
  }
  assert(!requests.some(p=>/sound\/radio\/(?:unknown|music)|sound\/music\//.test(p)));
  assert.deepEqual(errors,[]);
  await page.close();
 }
}finally{await browser.close();}
