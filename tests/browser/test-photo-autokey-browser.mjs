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
 await p.locator("[data-photo-tab=path]").click();assert(await p.locator("#photoAutoKey").isChecked());assert.equal(await p.locator("#photoKeyEase").inputValue(),"smooth");
 await p.locator("#photoKeyExpand").click();
 const keys=id=>p.locator('#photoCameraLane .photo-key-marker[data-track="'+id+'"]');
 assert.equal(await keys("all").count(),0);
 await p.locator("[data-photo-tab=camera]").click();
 await set("#photo-p0",first.origin[0]+30);
 await set("#photo-a1",first.angles[1]+15);
 await set("#photo-fov",80);
 assert.equal(await keys("p0").count(),1);assert.equal(await keys("a1").count(),1);assert.equal(await keys("fov").count(),1);assert.equal(await keys("p1").count(),0);assert.equal(await keys("all").count(),1);
 await p.locator("[data-photo-tab=path]").click();
 await p.locator("#photoEase-ease-in-out").click();
 await at(5);await p.locator("[data-photo-tab=camera]").click();
 await set("#photo-p0",first.origin[0]+90);await set("#photo-fov",100);
 await p.locator("[data-photo-tab=lens]").click();await set("#photo-fisheye",60);
 assert.equal(await keys("p0").count(),2);assert.equal(await keys("fov").count(),2);assert.equal(await keys("a1").count(),1);assert.equal(await keys("fisheye").count(),1);
 await at(4.5);
 await p.waitForFunction(x=>Math.abs(JSON.parse(document.querySelector("#view3d").dataset.cameraPose).origin[0]-x)<.2,first.origin[0]+60,{timeout:120000});
 assert.equal(await keys("all").count(),2,"scrubbing must not create keys");
 // Real pointer drag changes angles, keyboard movement changes position; multiple
 // input events at the same time still create just one key per changed channel.
 await p.locator("[data-photo-tab=camera]").click();
 if(!mobile){
  const box=await p.locator("#canvas3d").boundingBox(),x=box.x+box.width*.35,y=box.y+box.height*.45;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+60,y+20,{steps:10});await p.mouse.up();
  assert.equal(await keys("a0").count(),1);assert.equal(await keys("a1").count(),2);
  await p.keyboard.down("w");await p.waitForTimeout(120);await p.keyboard.up("w");
  assert.equal(await keys("p0").count(),3);assert.equal(await keys("p1").count(),1);
 }else{
  await set("#photo-a0",15);assert.equal(await keys("a0").count(),1);
 }
 await p.locator("[data-photo-tab=lens]").click();await p.locator("#photo-shape").selectOption("Star");assert.equal(await keys("shape").count(),1);assert.equal(await keys("dof").count(),1);
 await p.locator("[data-photo-tab=grade]").click();await p.locator("#photo-look").selectOption("Golden");assert(await p.locator("#photo-look-intensity").isVisible());await set("#photo-look-intensity",50);
 assert.equal(await keys("warmth").count(),1);
 await p.locator("[data-photo-tab=path]").click();await p.locator("#photoAutoKey").uncheck();assert.equal(await p.locator("#photoAutoKeyToggle").getAttribute("aria-pressed"),"false");
 await at(6);await p.locator("[data-photo-tab=camera]").click();await set("#photo-fov",95);
 assert.equal(await keys("fov").count(),2);
 await p.locator("[data-photo-tab=path]").click();assert(!(await p.locator("#photoAutoKey").isChecked()));
 await p.locator("#photoAutoKey").check();
 await p.locator("[data-photo-tab=camera]").click();await set("#photo-fov",110);
 assert.equal(await keys("fov").count(),3);
 await p.locator("[data-photo-tab=path]").click();
 await p.screenshot({path:"/tmp/auto-keys-"+backend+"-"+thread+".png"});
 const count=await keys("all").count();
 await p.locator('button[aria-label="Exit photo mode"]').click();await p.locator("#photoToggle").click();
 assert.equal(await keys("all").count(),count);assert(await p.locator("#photoAutoKey").isChecked());
 if(!mobile&&backend==="webgl2"){
  await p.reload();await p.locator("#demo").setInputFiles(process.env.REPLAY_PHOTO_DEM);await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:150000});await p.locator("#view3").click();await p.waitForFunction(()=>!!document.querySelector("#view3d").dataset.cameraPose,null,{timeout:120000});await p.locator("#photoToggle").click();
  assert.equal(await keys("all").count(),count);assert(await p.locator("#photoAutoKey").isChecked());assert(await p.locator("#photoKeyPreview").isChecked());
 }
 assert.deepEqual(errors,[]);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log("PASS auto key",backend,thread,mobile,count);await p.close();
 }
}finally{await b.close()}
