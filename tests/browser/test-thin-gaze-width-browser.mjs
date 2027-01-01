import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const {REPLAY_URL,REPLAY_ASSETS,REPLAY_FIXTURES,CHROMIUM,BACKEND="webgpu",REPLAY_SCREENSHOTS="/tmp"}=process.env;
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:CHROMIUM,args:["--no-sandbox","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 for(const [map,file,times,viewport,dpr] of [
  ["de_dust2","dust.dem",[114.82,179.1,100],{width:1440,height:900},1],
  ["de_train","train.dem",[1301,1351.76,1640.1,2890],{width:1440,height:900},1],
  ["de_dust2","dust.dem",[114.82,179.1,100],{width:844,height:390},3]
 ]){
  const page=await browser.newPage({viewport,deviceScaleFactor:dpr,hasTouch:dpr>1}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async r=>{const p=r.request().url().slice(root.length),body=await fs.readFile(REPLAY_ASSETS+"/"+p).catch(()=>null);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
  await page.goto(REPLAY_URL);await page.locator("#gpuBackend").evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event("change",{bubbles:true}));},BACKEND);
  await page.locator("#demo").setInputFiles(REPLAY_FIXTURES+"/"+file);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled&&!document.querySelector("#view3").disabled,null,{timeout:240000});
  const seek=t=>page.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
  const pose=()=>page.locator("#view3d").getAttribute("data-camera-pose").then(JSON.parse);
  const rendered=t=>page.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.04,t,{timeout:120000});
  await seek(times[0]);await page.locator("#view3").click();await rendered(times[0]);assert.deepEqual((await pose()).gazeBeams,[]);
  await page.locator("#gazeBeams").evaluate(e=>{e.checked=true;e.dispatchEvent(new Event("change",{bubbles:true}));});
  await page.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").gazeBeams?.length>0,null,{timeout:90000});
  const measured=[];
  const validate=(p)=>{for(const r of p.gazeBeams){assert.notEqual(r.slot,p.firstPersonPlayer);if(r.screenWidthCss){assert.equal(r.screenWidthCss.length,2);for(const w of r.screenWidthCss){assert(w>=1.15&&w<=1.35,`unexpected CSS width ${w}`);measured.push(w);}}}};
  validate(await pose());
  // Use close chase cameras and several recorded locations; even a ray
  // extending past the camera must be clipped before computing its width.
  await page.locator("#chase").evaluate(e=>e.click());await page.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").firstPersonPlayer===null,null,{timeout:90000});
  for(const time of times){await seek(time);await rendered(time);const p=await pose();validate(p);}
  assert(measured.length>0,`${map} no visible ribbons`);
  await page.locator("#canvas3d").screenshot({path:`${REPLAY_SCREENSHOTS}/thin-${BACKEND}-${map}-${dpr}.png`});
  await page.locator("#gazeBeams").evaluate(e=>{e.checked=false;e.dispatchEvent(new Event("change",{bubbles:true}));});await page.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").gazeBeams?.length===0);
  assert.deepEqual(errors,[]);console.log("PASS",BACKEND,map,"DPR",dpr,measured.length,"projected endpoint widths CSS px",Math.min(...measured),Math.max(...measured));await page.close();
 }
}finally{await browser.close();}
