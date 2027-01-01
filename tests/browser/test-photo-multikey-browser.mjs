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
 await p.locator("[data-photo-tab=path]").click();
 await p.locator("#photoKeyParameter").selectOption("fov");
 await p.locator("#photoKeyAdd").click();await p.locator("#photoEase-linear").click();
 for(const [t,v] of [[4.5,85],[5,100],[5.5,75]]){await at(t);await p.locator("[data-photo-tab=camera]").click();await set("#photo-fov",v);}
 await p.locator("[data-photo-tab=path]").click();await p.locator("#photoKeyExpand").click();await p.locator("#photoKeyFit").click();
 const keys=p.locator('#photoCameraLane .photo-key-marker[data-track="all"]');
 assert.equal(await keys.count(),4);
 await keys.nth(0).click();await keys.nth(2).click({modifiers:["Meta"]});
 assert.equal(await keys.nth(0).getAttribute("aria-pressed"),"true");assert.equal(await keys.nth(2).getAttribute("aria-pressed"),"true");
 assert.equal(await keys.nth(1).getAttribute("aria-pressed"),"false");
 assert.equal(await p.locator("#photoKeyEase").inputValue(),"mixed");
 await p.locator("#photoEase-ease-out").click();
 await keys.nth(0).click();assert.equal(await p.locator("#photoKeyEase").inputValue(),"ease-out");
 await keys.nth(2).click({modifiers:["Shift"]});
 assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"][aria-pressed="true"]').count(),3);
 await p.locator("#photoEase-ease-in-out").click();
 await keys.nth(1).click();assert.equal(await p.locator("#photoKeyEase").inputValue(),"ease-in-out");
 await keys.nth(3).click();assert.equal(await p.locator("#photoKeyEase").inputValue(),"smooth");
 await p.locator("#photoKeyMultiSelect").check();await keys.nth(0).click();assert.equal(await p.locator('#photoCameraLane .photo-key-marker[data-track="all"][aria-pressed="true"]').count(),2);
 assert(await p.locator("#photoKeyRemove svg").count());await p.locator("#photoKeyRemove").click();
 assert.equal(await keys.count(),2);assert.deepEqual(errors,[]);
 console.log("PASS multi key selection",backend,thread,mobile);await p.close();
 }
}finally{await b.close()}
