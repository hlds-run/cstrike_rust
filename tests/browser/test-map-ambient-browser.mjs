import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const base=process.env.REPLAY_URL??"http://127.0.0.1:8797/";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:(process.env.CHROMIUM_FLAGS||"").split(" ").filter(Boolean)});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const errors=[],requests=[];page.on("pageerror",e=>errors.push(String(e.message)));
 await page.route(root+"**",async route=>{
  const name=route.request().url().slice(root.length);requests.push(name);
  if(name==="manifest.json")return route.fulfill({body:await fs.readFile("/tmp/round-outcome-assets/manifest.json"),contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*"}});
  if(!/^(?:sound\/(?:weapons|debris|player|items|ambience)\/[a-z0-9_-]+\.wav|maps\/de_train\.(?:bsp|wad))$/.test(name))return route.fulfill({status:404});
  let bytes=null;for(const dir of ["/tmp/map-ambient-assets","/tmp/pickup-audio-assets","/tmp/audio-quality-assets","/tmp/round-outcome-assets"])if(!bytes)bytes=await fs.readFile(dir+"/"+name).catch(()=>null);
  return route.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
 });
 await page.goto(base);
 await page.evaluate(async()=>{
  const {ReplayAudio}=await import("../../src/browser/audio/replay-audio.js");
  window.mapStarts=[];
  const old=ReplayAudio.prototype.play;
  ReplayAudio.prototype.play=function(e,key,sample,due,speed,epoch,resume){
    const n=this.started; const value=old.call(this,e,key,sample,due,speed,epoch,resume);
    if(this.started>n&&e.path.startsWith("sound/ambience/")){
      const v=[...this.voices].findLast(x=>x.key===key&&x.event.time===e.time);
      window.mapStarts.push({path:e.path,entity:e.entity,channel:e.channel,time:e.time,due,resume:resume?.offset??null,pitch:v?.source.playbackRate.value,duration:sample.buffer.duration,left:v?.left.gain.value,right:v?.right.gain.value,endAt:v?.endAt,startAt:v?.startAt,loop:v?.source.loop,origin:e.origin,volume:e.volume,attenuation:e.attenuation});
    }
    window.liveAmbient=()=>[...this.voices].filter(v=>v.event.path?.startsWith("sound/ambience/")).map(v=>({path:v.event.path,key:v.key}));
    return value;
  };
 });
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM??"/tmp/scoreboard-train.dem");
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,{}, {timeout:140000});
 await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
 const seek=async time=>page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},time);
 const run=async({time,mark,slot,path,entity,origin})=>{
  await seek(mark);await page.locator(".player[data-slot='"+slot+"']:not([disabled])").click();await page.waitForTimeout(300);
  await page.locator("#play").click();
  await page.waitForFunction(({time,path,entity})=>window.mapStarts.some(x=>x.path===path&&Math.abs(x.time-time)<.00001&&x.entity===entity),{time,path,entity},{timeout:20000});
  const starts=await page.evaluate(()=>window.mapStarts),event=starts.find(x=>x.path===path&&Math.abs(x.time-time)<.00001&&x.entity===entity);
  assert(event&&event.pitch===1&&event.channel===6&&event.loop===false);
  assert.deepEqual(event.origin,origin);assert(event.left>0||event.right>0,"recorded positional cue should reach nearby camera");
  const live=await page.evaluate(()=>window.liveAmbient());
  assert.equal(new Set(live.map(x=>x.key)).size,live.length,"static sources do not stack");
  await page.locator("#play").click();assert.equal((await page.evaluate(()=>window.liveAmbient())).length,0,"paused voices stopped");
  console.log("PASS actual map cue",JSON.stringify(event));
 };
 await run({time:625.8610229492188,mark:625.70,slot:+process.env.JET_SLOT||5,path:"sound/ambience/jetflyby1.wav",entity:546,origin:[416,56,340]});
 await run({time:1229.31103515625,mark:1229.15,slot:+process.env.DOG_SLOT||10,path:"sound/ambience/dog7.wav",entity:551,origin:[76,-1024,-320]});
 await run({time:1508.6510009765625,mark:1508.48,slot:3,path:"sound/ambience/dog6.wav",entity:550,origin:[-96,-160,-184]});
 assert(requests.includes("sound/ambience/jetflyby1.wav"));assert(requests.includes("sound/ambience/dog7.wav"));
 assert(!requests.some(x=>x==="sound/ambience/boomer.wav"||x.includes("music")));
 const starts=await page.evaluate(()=>window.mapStarts);
 const ambientLoop=starts.find(x=>x.path==="sound/ambience/flies.wav"&&x.loop===true&&x.resume!==null);
 assert(ambientLoop,"recorded active static loop must rehydrate on seek");console.log("PASS recorded ambient loop resume",JSON.stringify(ambientLoop));
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
