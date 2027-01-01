import fs from 'node:fs/promises';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const backend=process.env.BACKEND||"webgpu",map=process.env.MAP||"de_dust2",testType=process.env.TEST_TYPE||"synthetic";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],requests=[];page.on("pageerror",e=>errors.push(e.message));
 page.on("request",r=>{if(r.url().includes("/hd-v1/"))requests.push(r.url())});
 await page.route(root+"**",async route=>{const key=route.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+key).catch(()=>(process.env.HD_SOURCE_ASSETS?fs.readFile(process.env.HD_SOURCE_ASSETS+"/"+key).catch(()=>null):null));return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:key==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.goto(process.env.REPLAY_URL);
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEMO);
 await page.waitForFunction(()=>!document.querySelector("#view3").disabled&&document.querySelector("#previewNotice").hidden&&!document.querySelector("#protocolToggle").disabled,null,{timeout:180000});
 await page.locator('#observerSettings').evaluate(e=>e.open=true);
 await page.locator("#gpuBackend").selectOption(backend);
 await page.locator('#renderThread').selectOption(process.env.RENDER_THREAD||"main");
 await page.locator('#observerSettings').evaluate(e=>e.open=false);
 await page.locator("#view3").click();
 await page.waitForFunction(b=>document.querySelector("#view3d").dataset.backend===b&&document.querySelector("#view3d").dataset.replayFrameTime!==undefined,backend,{timeout:120000});
 if(await page.locator("#directorAuto").getAttribute("aria-pressed")==="true")await page.locator("#directorAuto").click();
 if(process.env.SEEK){await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},+process.env.SEEK);await page.waitForFunction(t=>Math.abs(+document.querySelector("#view3d").dataset.replayFrameTime-t)<.1,+process.env.SEEK,{timeout:30000});}
 if(process.env.SLOT)await page.locator(".player[data-slot=\""+process.env.SLOT+"\"]:not([disabled])").click();
 // Fix the same camera and playback position, avoid sample loading noise.
 await sleep(1800);
 assert.equal(requests.length,0,"original mode must never fetch HD");
 await page.locator('#observerSettings').evaluate(e=>e.open=true);
 await page.waitForFunction(()=>!document.querySelector("#hdTextures").disabled);
 await page.locator('#observerSettings').evaluate(e=>e.open=false);
 async function shot(label){
   await sleep(500);
   const p=await page.locator("#canvas3d").screenshot({path:"/tmp/hd-"+testType+"-"+map+"-"+backend+"-"+label+".png"});
   return crypto.createHash("sha256").update(p).digest("hex");
 }
 const pose=await page.locator("#view3d").getAttribute("data-camera-pose"),time=await page.locator("#view3d").getAttribute("data-replay-frame-time");
 const original=await shot("original");
 await page.locator('#observerSettings').evaluate(e=>e.open=true);
 if(process.env.LOCAL_PACK)await page.locator("#hdTextureFile").setInputFiles(process.env.LOCAL_PACK);
 else await page.locator("#hdTextures").selectOption("hd");
 await page.waitForFunction(()=>["hd","unavailable"].includes(document.querySelector("#view3d").dataset.hdTextures),null,{timeout:180000});
 console.log("HD status",await page.locator("#hdTexturesStatus").textContent());
 assert.equal(await page.locator("#view3d").getAttribute("data-hd-textures"),"hd");
 await page.locator('#observerSettings').evaluate(e=>e.open=false);
 const hd=await shot("hd");assert.notEqual(hd,original,"HD must make actual pixels change");
 await page.locator('#observerSettings').evaluate(e=>e.open=true);await page.locator("#hdTextures").selectOption("original");
 await page.waitForFunction(()=>document.querySelector("#view3d").dataset.hdTextures==="original");
 await page.locator('#observerSettings').evaluate(e=>e.open=false);
 const restored=await shot("restored");console.log("time/pose",time,await page.locator("#view3d").getAttribute("data-replay-frame-time"),pose,await page.locator("#view3d").getAttribute("data-camera-pose"));assert.equal(restored,original,"Off must restore the exact original render");
 assert.equal(await page.locator("#view3d").getAttribute("data-replay-frame-time"),time);
 assert.equal(await page.locator("#view3d").getAttribute("data-camera-pose"),pose);
 assert.deepEqual(errors,[]);
 if(process.env.LOCAL_PACK)assert.equal(requests.length,0,"local pack must not fetch public HD assets");
 console.log("PASS",map,backend,testType,{original,hd,restored,requests:requests.length});
}finally{await browser.close();}
