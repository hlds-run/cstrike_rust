import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-webgpu","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/stock-assets/v1/**",async r=>{const p=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];const bytes=await fs.readFile(process.env.REPLAY_ASSETS+"/"+p).catch(()=>null);return r.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_POV);
 await page.waitForFunction(()=>!document.querySelector("#view3").disabled&&document.querySelector("#mapname").textContent==="de_dust2",null,{timeout:90000});
 const slider=page.locator("#seek"),min=Number(await slider.getAttribute("min")),max=Number(await slider.getAttribute("max"));
 const seek=t=>slider.evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
 await seek(Math.min(max,min+40));await page.locator("#view3").click();await page.waitForFunction(()=>Number(document.querySelector("#view3d").dataset.renderedModels)>0&&!document.querySelector("#radarBox").hidden,null,{timeout:90000});
 const samples=[];
 for(const t of [min+20,min+60,min+100,min+150]){
  if(t>max)continue;await seek(t);
  await page.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.04,t,{timeout:60000});
  const data=await page.locator("#radarCanvas").evaluate(c=>({...c.dataset}));
  assert.equal(data.solo,"false","this is a multiplayer POV, not KZ");assert.equal(data.focusZoom,undefined);assert.equal(data.focusCenter,undefined);samples.push({t,players:data.players});
 }
 assert(samples.length>=3);assert.deepEqual(errors,[]);await page.locator("#view3d").screenshot({path:"/tmp/pov-wide-radar.png"});console.log("PASS multiplayer POV stays wide across different player counts",samples);
}finally{await browser.close();}
