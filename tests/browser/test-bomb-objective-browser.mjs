import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {chromium} from 'playwright';
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage",...(process.env.TEST_3D?["--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--enable-unsafe-swiftshader","--use-angle=swiftshader"]:[])]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async route=>{const name=route.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+name).catch(()=>null)||await fs.readFile("/tmp/radio-assets/"+name).catch(()=>null)||await fs.readFile("/tmp/sky-render-fix/assets/"+name).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:name==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
  await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_DEMO);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:180000});
  if(process.env.TEST_3D){await page.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:60000});await page.locator("#view3").click();}else await page.locator("#view2").click();
  const seek=async t=>page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
  const mark=page.locator(".timeline-objective-action[data-confirmed=true]");
  assert(await mark.count()>2);
  const plant=+await page.locator(".timeline-objective-action[data-action=plant]").first().getAttribute("data-time");
  const defuse=+await page.locator(".timeline-objective-action[data-action=defuse][data-confirmed=true]").first().getAttribute("data-time");
  await seek(plant+1);await page.waitForFunction(()=>document.querySelector(".scoreline").dataset.bombMode==="planting");assert.match(await page.locator("#bombActionName").textContent(),/Planting/);assert.match(await page.locator("#bombActionTime").textContent(),/s/);
  await page.locator("#viewer").screenshot({path:"/tmp/objective-plant.png"});
  await seek(defuse+1);await page.waitForFunction(()=>document.querySelector("#bombAction").dataset.action==="defuse"&&!document.querySelector("#bombAction").hidden);assert.match(await page.locator("#bombActionName").textContent(),/Defusing/);
  const before=await page.locator("#bombActionTime").textContent();assert.match(before,/s/);
  if(process.env.TEST_3D){await page.waitForFunction(t=>{const el=document.querySelector("#view3d");return !el.hidden&&Math.abs(+el.dataset.replayFrameTime-t)<.1;},defuse+1,{timeout:60000});}
  await page.locator("#viewer").screenshot({path:"/tmp/objective-defuse.png"});
  await seek(defuse+3);await page.waitForFunction(v=>document.querySelector("#bombActionTime").textContent!==v,before);
  await seek(defuse+1);await page.waitForFunction(v=>document.querySelector("#bombActionTime").textContent===v,before);
  await seek(defuse+5.25);await page.waitForFunction(()=>document.querySelector(".scoreline").dataset.bombMode==="defused");
  assert(await page.locator("#bombAction").isHidden());
  await page.locator("#viewer").screenshot({path:"/tmp/objective-defused.png"});
  await seek(defuse+1);await page.waitForFunction(()=>document.querySelector(".scoreline").dataset.bombMode==="planted");
  if(!process.env.TEST_3D)for(const [width,height] of [[390,844],[844,390]]){await page.setViewportSize({width,height});await page.waitForTimeout(300);const b=await page.locator("#bombAction").boundingBox();assert(b&&b.x>=0&&b.x+b.width<=width+.5);await page.locator("#viewer").screenshot({path:"/tmp/objective-mobile-"+width+".png"});}
  assert.deepEqual(errors,[]);console.log("PASS actual replay objective plant, defuse, completion, rewind, mobile",plant,defuse,before);
}finally{await browser.close();}
