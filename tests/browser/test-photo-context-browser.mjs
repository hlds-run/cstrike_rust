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
 await p.locator("#photoKeyParameter").selectOption("fov");await p.locator("#photoKeyAdd").click();
 for(const [t,v] of [[4.5,85],[5,100],[5.5,75]]){await at(t);await p.locator("[data-photo-tab=camera]").click();await set("#photo-fov",v);}
 await p.locator("[data-photo-tab=path]").click();await p.locator("#photoKeyExpand").click();await p.locator("#photoKeyFit").click();
 const keys=p.locator('#photoCameraLane .photo-key-marker[data-track="all"]'),menu=p.locator("#timelineContextMenu");
 assert.equal(await keys.count(),4);
 if(!mobile){
  await keys.nth(0).click();await keys.nth(2).click({modifiers:["Control"]});await keys.nth(2).click({button:"right"});
 }else{
  await keys.nth(0).click();await p.locator("#photoKeyMultiSelect").check();await keys.nth(2).click();await p.locator("#photoKeyMenu").click();
 }
 assert(await menu.isVisible());assert((await menu.textContent()).includes("2 keys"));await p.screenshot({path:"/tmp/replay-lab-menu-"+backend+"-"+thread+".png"});
 await menu.locator('[data-action="ease"]').click();await menu.locator('[data-action="ease-ease-out"]').click();assert(!(await menu.isVisible()));
 if(mobile)await p.locator("#photoKeyMultiSelect").uncheck();
 await keys.nth(0).click();assert.equal(await p.locator("#photoKeyEase").inputValue(),"ease-out");
 await keys.nth(1).click();assert.equal(await p.locator("#photoKeyEase").inputValue(),"smooth");
 if(!mobile){
  // Clicking a key focuses the actual diamond; navigate like a timeline editor.
  await p.keyboard.press("l");assert.equal(await keys.nth(2).getAttribute("aria-pressed"),"true");
  await p.keyboard.press("j");assert.equal(await keys.nth(1).getAttribute("aria-pressed"),"true");
  await p.keyboard.press("ArrowRight");assert.equal(await keys.nth(2).getAttribute("aria-pressed"),"true");
  await p.keyboard.press("Shift+F10");assert(await menu.isVisible());await p.keyboard.press("Escape");assert(!(await menu.isVisible()));assert(await p.locator("#photoPanel").isVisible());
 }
 if(!mobile){
  const c=await p.locator("#canvas3d").boundingBox(),x=c.x+c.width*.33,y=c.y+c.height*.45;
  await p.mouse.click(x,y,{button:"right"});assert(await menu.isVisible());assert(await menu.locator('[data-action="key-all"]').isVisible());
  await p.keyboard.press("Escape");assert(await p.locator("#photoPanel").isVisible());
  const before=await getPose();
  await p.mouse.move(x,y);await p.mouse.down({button:"right"});await p.mouse.move(x+55,y+20,{steps:5});await p.mouse.up({button:"right"});
  assert(!(await menu.isVisible()));await p.waitForFunction(a=>Math.abs(JSON.parse(document.querySelector("#view3d").dataset.cameraPose).angles[1]-a)>2,before.angles[1],{timeout:120000});
  await p.locator("#fullscreen").click();await p.waitForFunction(()=>document.fullscreenElement||document.querySelector("#viewer").classList.contains("immersive"));
  const fc=await p.locator("#canvas3d").boundingBox();await p.mouse.click(fc.x+fc.width*.32,fc.y+fc.height*.4,{button:"right"});assert(await menu.isVisible());
  const mr=await menu.boundingBox(),vp=p.viewportSize();assert(mr.x>=0&&mr.y>=0&&mr.x+mr.width<=vp.width+1&&mr.y+mr.height<=vp.height+1);
  await p.keyboard.press("Escape");await p.locator("#fullscreen").click();
 }
 await p.screenshot({path:"/tmp/replay-lab-context-"+backend+"-"+thread+".png"});
 // The main rail uses its own menu without intercepting normal drag or the
 // fullscreen radial menu. Go to A/B from clicked timestamps.
 if(!mobile){
  const rail=p.locator("#timelineRail"),r=await rail.boundingBox(),view=await p.locator("#timelineViewport").boundingBox(),x=Math.max(view.x+160,Math.min(view.x+view.width-10,r.x+r.width*.09)),y=r.y+r.height/2;
  await p.mouse.click(x,y,{button:"right"});assert(await menu.isVisible());
  await menu.locator('[data-action="camera-keys"]').click();assert(await menu.locator('[data-action="add-key"]').isVisible());
  await p.keyboard.press("Escape");assert(!(await menu.isVisible()));
  await p.locator('button[aria-label="Exit photo mode"]').click();
  const nr=await rail.boundingBox(),nv=await p.locator("#timelineViewport").boundingBox();await p.mouse.click(nv.x+nv.width*.45,nr.y+nr.height/2,{button:"right"});assert(await menu.isVisible());await menu.locator('[data-action="set-a"]').click();assert(!(await menu.isVisible()));
 }
 assert.deepEqual(errors,[]);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log("PASS timeline and key context",backend,thread,mobile);await p.close();
 }
}finally{await b.close()}
