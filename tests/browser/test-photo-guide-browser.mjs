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
 const first=await getPose(),yaw=first.angles[1]*Math.PI/180,pitch=first.angles[0]*Math.PI/180;
 const forward=[Math.cos(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.sin(yaw),-Math.sin(pitch)],right=[Math.sin(yaw),-Math.cos(yaw),0];
 await p.locator("[data-photo-tab=path]").click();
 await p.locator("#photoKeyParameter").selectOption("all");await p.locator("#photoKeyAdd").click();
 for(const [t,d,side] of [[4.5,90,-38],[5,150,50],[5.5,260,5]]){
  await at(t);await p.locator("[data-photo-tab=camera]").click();
  for(let i=0;i<3;i++)await set("#photo-p"+i,first.origin[i]+forward[i]*d+right[i]*side);
  await set("#photo-a1",first.angles[1]+side*.12);
 }
 await at(4);await p.locator("[data-photo-tab=path]").click();
 await p.locator("#photoPathGuide").check();await p.locator("#photoPathInspect").click();assert.equal(await p.locator("#photoPathInspect").getAttribute("aria-pressed"),"true");
 const guide=p.locator("#photoCameraGuide"),keyCount=await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count();
 await p.waitForFunction(()=>Number(document.querySelector("#photoCameraGuide").dataset.segments)>0,null,{timeout:120000});
 if(!mobile){await p.locator("[data-photo-tab=camera]").click();await p.keyboard.down("s");await p.waitForTimeout(150);await p.keyboard.up("s");await p.locator("[data-photo-tab=path]").click();}
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count(),keyCount);
 assert(await p.locator("#photoExport").isDisabled());
 await p.screenshot({path:"/tmp/replay-lab-guide-"+backend+"-"+thread+".png"});
 await p.locator("#photoPathInspect").click();assert.equal(await p.locator("#photoPathInspect").getAttribute("aria-pressed"),"false");
 await p.waitForFunction(o=>Math.abs(JSON.parse(document.querySelector("#view3d").dataset.cameraPose).origin[0]-o)<1,first.origin[0],{timeout:120000});
 await p.locator("#photoPathGuide").uncheck();assert(!(await guide.isVisible()));
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"]').count(),keyCount);
 assert.deepEqual(errors,[]);console.log("PASS camera guide inspection",backend,thread,mobile);await p.close();
 }
}finally{await b.close()}
