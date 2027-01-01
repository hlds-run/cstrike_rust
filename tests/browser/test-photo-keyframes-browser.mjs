import {chromium} from "playwright";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--disable-vulkan-surface"]});
const files={"manifest.json":process.env.REPLAY_PHOTO_MANIFEST,"maps/de_dust2.bsp":process.env.REPLAY_PHOTO_BSP,"maps/de_dust2.wad":process.env.REPLAY_PHOTO_WAD};
for(const [path,name] of [["models/player/gsg9/gsg9.mdl","gsg9.mdl"],["models/p_knife.mdl","p_knife.mdl"],["models/v_knife.mdl","v_knife.mdl"]])files[path]=process.env.REPLAY_GIF_MODELS+"/"+name;
const cases=JSON.parse(process.env.REPLAY_KEY_CASES||'[["webgl2","worker",false],["webgpu","worker",false],["webgl2","main",true]]');
try{
 for(const [backend,thread,mobile] of cases){
 const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1400,height:900},hasTouch:mobile,acceptDownloads:true});
 const errors=[];p.on("pageerror",e=>{errors.push(e.message);console.log("pageerror",e.message)});
 await p.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",async route=>{const n=route.request().url().split("/stock-assets/v1/")[1];if(files[n])await route.fulfill({status:200,body:await readFile(files[n]),contentType:n.endsWith("json")?"application/json":"application/octet-stream"});else await route.fulfill({status:404});});
 await p.goto(process.env.REPLAY_URL);await p.locator("#demo").setInputFiles(process.env.REPLAY_PHOTO_DEM);
 await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:150000});
 const set=async(id,v)=>p.locator(id).evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event("change",{bubbles:true}));},v);
 await set("#gpuBackend",backend);await set("#renderThread",thread);await p.locator("#view3").click();
 await p.waitForFunction(()=>!!document.querySelector("#view3d").dataset.cameraPose&&!document.querySelector("#photoToggle").disabled,null,{timeout:120000});
 const base=Number(await p.locator("#seek").getAttribute("min")),at=async t=>{await set("#seek",base+t);await p.locator("#seek").evaluate(e=>e.dispatchEvent(new Event("input",{bubbles:true})));await p.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.02,base+t,{timeout:120000});};
 const getPose=()=>p.locator("#view3d").evaluate(v=>JSON.parse(v.dataset.cameraPose));
 const hash=()=>p.locator("#photoCanvas").evaluate(e=>{const d=e.getContext("2d").getImageData(0,0,e.width,e.height).data;let h=2166136261;for(let i=0;i<d.length;i+=9)h=Math.imul(h^d[i],16777619);return h>>>0;});
 await at(4);await p.locator("#photoToggle").click();await p.locator("#photoCanvas").waitFor({state:"visible",timeout:120000});
 if(!(await p.locator("#photoSettings").isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();
 const first=await getPose();
 await p.locator("[data-photo-tab=lens]").click();await set("#photo-fisheye",-80);
 await p.locator("[data-photo-tab=path]").click();await p.locator("#photoAutoKey").uncheck();await p.locator("#photoKeyAdd").click();await p.locator("#photoEase-linear").click();
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count(),1);
 await at(5);await p.locator("[data-photo-tab=camera]").click();await set("#photo-p0",first.origin[0]+70);await set("#photo-a1",first.angles[1]+35);await set("#photo-fov",80);
 await p.locator("[data-photo-tab=lens]").click();await set("#photo-fisheye",80);
 await p.locator("[data-photo-tab=path]").click();await p.locator("#photoKeyParameter").selectOption("all");await p.locator("#photoKeyAdd").click();
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count(),2);
 await p.locator("#photoKeyExpand").click();assert.equal(await p.locator("#photoCameraLane .photo-key-track-scroll .photo-key-row").count(),21);
 await at(4.5);
 await p.waitForFunction(x=>Math.abs(JSON.parse(document.querySelector("#view3d").dataset.cameraPose).origin[0]-x)<.2,first.origin[0]+35,{timeout:120000});
 // Key only lens distortion independently midway; transform retains interpolation.
 await p.locator("[data-photo-tab=lens]").click();await set("#photo-fisheye",-30);await p.locator("[data-photo-tab=path]").click();await p.locator("#photoKeyParameter").selectOption("fisheye");await p.locator("#photoKeyAdd").click();
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="fisheye"]').count(),3);
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="p0"]').count(),2);
 await p.locator("#photoKeyTime").fill("4.600");await p.locator("#photoKeyTime").dispatchEvent("change");
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="fisheye"]').count(),3);
 await p.locator("#photoKeyValue").fill("-45");await p.locator("#photoKeyValue").dispatchEvent("change");assert((await p.locator("#photoKeyInfo").textContent()).includes("-45"));
 await p.locator("#photoKeyFit").click();await p.waitForFunction(()=>Number(document.querySelector("#timelineViewport").dataset.zoom)>10);
 await p.screenshot({path:"/tmp/keys-expanded-"+backend+"-"+thread+".png"});
 if(!mobile){
  // Zoom in to separate close keys and then drag the aggregate diamond
  // from 4.600 to 4.800 without modifying the adjacent key.
  const mark=p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').nth(1);await mark.scrollIntoViewIfNeeded();
  const box=await mark.boundingBox(), rr=await p.locator("#timelineRail").boundingBox(), duration=Number(await p.locator("#seek").getAttribute("max"))-base;
  await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+box.width/2+rr.width*.15/duration,box.y+box.height/2,{steps:5});await p.mouse.up();
  const moved=Number(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').nth(1).getAttribute("data-time"));assert(Math.abs(moved-(base+4.75))<.035);
 }
 await p.locator("#photoKeyExpand").click();await p.screenshot({path:"/tmp/keys-"+backend+"-"+thread+"-ui.png"});
 // Play the authored camera range, keeping Photo Mode present.
 await p.locator("#photoKeyPlay").click();
 await p.waitForFunction(t=>Number(document.querySelector("#seek").value)>=t-.03,base+5,{timeout:60000});
 assert(await p.locator("#photoPanel").isVisible());
 // Export camera path to silent MP4; preview and downloaded bytes must match.
 await p.locator("#photoKeyClip").click();assert.equal(await p.locator("#photoGifMotion").inputValue(),"path");
 await p.locator("#photoClipFormat").selectOption("mp4");await p.locator("#photoClipAudio").uncheck();await p.locator("#photoGifFps").selectOption("10");await p.locator("#photoGifSize").selectOption("480");
 await p.locator("#photoGifPreview").click();
 await p.waitForFunction(()=>document.querySelector("#photoClipPreviewVideo").readyState>=2,null,{timeout:150000});
 const bytes=await p.locator("#photoClipPreviewVideo").evaluate(async e=>Array.from(new Uint8Array(await(await fetch(e.src)).arrayBuffer())));
 const download=p.waitForEvent("download",{timeout:30000});await p.locator("#photoGifExport").click();
 const path="/tmp/keypath-"+backend+"-"+thread+".mp4";await(await download).saveAs(path);assert.deepEqual(await readFile(path),Buffer.from(bytes));
 // Retain camera tracks across a Photo Mode close/reopen.
 await p.locator('button[aria-label="Exit photo mode"]').click();assert(!await p.locator("#photoCameraLane").isVisible());await p.locator("#photoToggle").click();assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count(),3);
 // Recorded first-person, weapon model and both signed optics.
 await p.locator("[data-photo-tab=camera]").click();await p.getByRole("button",{name:"First-person lens"}).click();
 await p.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"null")?.recorded===true,null,{timeout:120000});
 await p.locator("[data-photo-tab=lens]").click();await set("#photo-fisheye",-100);
 await p.waitForFunction(()=>document.querySelector("#photoCanvas").width>1&&JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"null")?.recorded===true,null,{timeout:120000});
 await p.waitForTimeout(500);const negative=await hash();await set("#photo-fisheye",100);await p.waitForFunction(h=>{const e=document.querySelector("#photoCanvas"),d=e.getContext("2d").getImageData(0,0,e.width,e.height).data;let n=2166136261;for(let i=0;i<d.length;i+=9)n=Math.imul(n^d[i],16777619);return (n>>>0)!==h;},negative,{timeout:120000});
 await p.locator("[data-photo-tab=gif]").click();assert.equal(await p.locator("#photoGifMotion").inputValue(),"first");
 await p.locator("#photoGifStart").fill("4.000");await p.locator("#photoGifStart").dispatchEvent("change");await p.locator("#photoGifEnd").fill("4.400");await p.locator("#photoGifEnd").dispatchEvent("change");
 await p.locator("#photoGifPreview").click();await p.waitForFunction(()=>document.querySelector("#photoClipPreviewVideo").readyState>=2,null,{timeout:150000});
 const dl=p.waitForEvent("download");await p.locator("#photoGifExport").click();await(await dl).saveAs("/tmp/keyfirst-"+backend+"-"+thread+".mp4");
 if(!mobile&&backend==="webgl2"){
  await p.reload();await p.locator("#demo").setInputFiles(process.env.REPLAY_PHOTO_DEM);await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:150000});await p.locator("#view3").click();await p.waitForFunction(()=>!!document.querySelector("#view3d").dataset.cameraPose,null,{timeout:120000});await p.locator("#photoToggle").click();
  assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count(),3);
 }
 assert.deepEqual(errors,[]);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));console.log("PASS",backend,thread,mobile,path,"first-person and lens");await p.close();
 }
}finally{await b.close()}
