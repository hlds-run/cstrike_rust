import fs from "node:fs/promises";import assert from "node:assert/strict";import {chromium} from "playwright";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--autoplay-policy=no-user-gesture-required"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async route=>{const key=route.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+key).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
  await page.goto(process.env.REPLAY_URL);
  await page.evaluate(async()=>{window.keypadStarts=[];const {ReplayAudio,isKeypadEffect}=await import("../../src/browser/audio/replay-audio.js");const orig=ReplayAudio.prototype.play;
    ReplayAudio.prototype.play=function(e,key,sample,due,speed,epoch,resume){
      const before=new Set(this.voices),out=orig.call(this,e,key,sample,due,speed,epoch,resume);
      if(isKeypadEffect(e.path)){const v=[...this.voices].find(v=>!before.has(v));if(v)window.keypadStarts.push({time:e.time,source:e.source,slot:e.entity,listener:this.listener?.slot,rate:v.source.playbackRate.value,left:v.left.gain.value,right:v.right.gain.value,duration:sample.buffer.duration,sampleRate:sample.buffer.sampleRate,peak:Math.max(...sample.buffer.getChannelData(0).map(Math.abs))});}return out;
    };
  });
  await page.locator("#demo").setInputFiles(process.env.REPLAY_DEMO);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled&&Number(document.querySelector("#soundStatus").dataset.reconstructedKeypad)>0,null,{timeout:180000});
  await page.locator("#view2").click();
  const start=+await page.locator(".timeline-objective-action[data-action=plant]").first().getAttribute("data-time"),slot=Number(process.env.PLANT_SLOT);
  const seek=async t=>page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
  await seek(start+.25);
  await page.waitForFunction(()=>!document.querySelector("#bombAction").hidden&&document.querySelector("#bombAction").dataset.action==="plant");
  await page.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();
  await page.waitForTimeout(300);
  if(await page.locator("#soundToggle").getAttribute("aria-pressed")!=="true")await page.locator("#soundToggle").click();
  await page.locator("#play").click();
  await page.waitForFunction(()=>window.keypadStarts.length===7,null,{timeout:30000});
  await page.locator("#play").click();
  const results=await page.evaluate(()=>window.keypadStarts);
  assert.deepEqual(results.map(x=>Math.round((x.time-start)*33)),[39,47,54,62,70,78,84]);
  assert(results.every(x=>x.source==="reconstructedPlantAnimation"&&x.slot===slot&&x.listener===slot&&x.rate===1&&x.left>0&&x.right>0&&x.peak>0&&Math.abs(x.duration-.14163)<.0002));
  await seek(start+.25);await page.waitForTimeout(200);
  const other=page.locator('.player:not([disabled]):not([data-slot="'+slot+'"])').first();await other.click();
  await page.locator("#play").click();await page.waitForTimeout(3800);await page.locator("#play").click();
  assert.equal(await page.evaluate(()=>window.keypadStarts.length),7,"do not leak local viewmodel sound to other player");
  await seek(start+.25);await page.waitForTimeout(200);await page.locator('.player[data-slot="'+slot+'"]:not([disabled])').click();
  await page.locator("#play").click();await page.waitForFunction(()=>window.keypadStarts.length===14,null,{timeout:30000});
  await page.locator("#play").click();assert.deepEqual(errors,[]);
  console.log("PASS actual replay C4 keypad 7 native-threshold decoded cues, correct camera, rewind, silence for other camera",JSON.stringify(results));
}finally{await browser.close();}
