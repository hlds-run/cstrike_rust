import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
try{
 for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:844,height:390}:{width:1440,height:900},hasTouch:mobile,deviceScaleFactor:mobile?3:1});const errors=[];page.on("pageerror",e=>errors.push(String(e.message)));
  if(mobile)await page.addInitScript(()=>{Element.prototype.requestFullscreen=undefined;});
  await page.route("**/stock-assets/v1/**",async route=>{const name=new URL(route.request().url()).pathname.split("/stock-assets/v1/")[1];const bytes=await fs.readFile("/tmp/radio-assets/"+name).catch(()=>null);return route.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:name==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});});
  await page.goto(process.env.REPLAY_URL??"http://127.0.0.1:8797/");await page.locator("#demo").setInputFiles("/tmp/dust-radio.dem");await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:100000});
  await page.locator("#view2").click();
  await page.locator("#fullscreen").click();
  await page.waitForFunction(mobile=>mobile?document.querySelector("#viewer").classList.contains("immersive"):document.fullscreenElement?.id==="viewer",mobile,{timeout:10000});
  const field=await page.locator(".field").boundingBox();await page.mouse.move(field.x+field.width*.65,field.y+field.height*.4);
  await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",null,{timeout:10000});
  assert.equal(await page.locator("#viewer .controls").evaluate(e=>e.inert),true);
  if(mobile)await page.touchscreen.tap(field.x+field.width*.6,field.y+field.height*.4);else await page.mouse.move(field.x+field.width*.7,field.y+field.height*.45);
  await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="false",null,{timeout:10000});await page.waitForTimeout(300);
  assert.equal(await page.locator("#viewer .controls").evaluate(e=>e.inert),false);
  assert(await page.locator("#timelineRail").isVisible());assert.deepEqual(errors,[]);
  console.log("PASS fullscreen unified rail",mobile?"mobile fallback":"desktop native");await page.close();
 }
}finally{await browser.close();}
