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
 await p.locator("[data-photo-tab=path]").click();
 assert(await p.locator("#photoAutoKey").isChecked());assert.equal(await p.locator("#photoKeyEase").inputValue(),"smooth");
 await p.locator("#photoKeyExpand").click();
 await p.locator("[data-photo-tab=camera]").click();
 await set("#photo-p0",first.origin[0]+30);
 await p.locator("[data-photo-tab=path]").click();assert.equal(await p.locator("#photoKeyEase").inputValue(),"smooth");
 // Simulate real pointer seek, then physical movement immediately, without a
 // click on the camera viewport. The timeline intentionally focuses #seek.
 if(!mobile){
  const rail=await p.locator("#timelineRail").boundingBox(),duration=Number(await p.locator("#seek").getAttribute("max"))-base;
  const x=rail.x+rail.width*(5.2/duration),y=rail.y+rail.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+6,y,{steps:4});await p.mouse.up();
  await p.waitForFunction(()=>document.activeElement?.id==="canvas3d");
  const current=await getPose();
  const prior=Number(await p.locator("#seek").inputValue());
  await p.keyboard.down("w");await p.waitForTimeout(140);await p.keyboard.up("w");
  await p.waitForFunction(origin=>Math.hypot(...JSON.parse(document.querySelector("#view3d").dataset.cameraPose).origin.map((v,i)=>v-origin[i]))>2,current.origin,{timeout:120000});
  await p.keyboard.press("Period");
  await p.waitForFunction(t=>Number(document.querySelector("#seek").value)>t,prior);
  const ahead=Number(await p.locator("#seek").inputValue());
  await p.keyboard.press("Comma");await p.waitForFunction(t=>Number(document.querySelector("#seek").value)<t,ahead);
  // A range focused by keyboard remains an accessible range, but physical
  // Б / Ю still step and keep Photo Mode open.
  await p.locator("#seek").focus();const old=Number(await p.locator("#seek").inputValue());
  await p.locator("#seek").dispatchEvent("keydown",{key:"ю",code:"Period",bubbles:true});await p.locator("#seek").dispatchEvent("keyup",{key:"ю",code:"Period",bubbles:true});
  await p.waitForFunction(t=>Number(document.querySelector("#seek").value)>t,old);
  assert(await p.locator("#photoPanel").isVisible());
 }
 await at(6);await p.locator("[data-photo-tab=lens]").click();
 await p.locator("#photo-dof").check();
 await p.waitForFunction(()=>document.querySelector("#viewer").dataset.photoSamples==="12",null,{timeout:120000});
 await at(7.001);await p.locator("#photo-dof").uncheck();assert(!(await p.locator("#photo-dof").isChecked()));
 await p.waitForFunction(()=>document.querySelector("#viewer").dataset.photoSamples==="1",null,{timeout:120000});
 await at(6.5);assert(await p.locator("#photo-dof").isChecked());
 await at(7.001);assert(!(await p.locator("#photo-dof").isChecked()));
 await p.locator("#photo-dof").check();assert(await p.locator("#photo-dof").isChecked());
 await p.waitForFunction(()=>document.querySelector("#viewer").dataset.photoSamples==="12",null,{timeout:120000});
 await p.locator("#photo-dof").uncheck();assert(!(await p.locator("#photo-dof").isChecked()));
 await p.waitForFunction(()=>document.querySelector("#viewer").dataset.photoSamples==="1",null,{timeout:120000});
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="dof"]').count(),2);
 assert.deepEqual(errors,[]);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log("PASS photo controls",backend,thread,mobile);await p.close();
 }
}finally{await b.close()}
