import {chromium} from "playwright";
import assert from "node:assert/strict";
import {mkdir,readFile} from "node:fs/promises";
import path from "node:path";
const env=process.env,output=env.REPLAY_TEST_OUT||"/tmp/replay-photo-tabs";
const files={"manifest.json":env.REPLAY_PHOTO_MANIFEST,"maps/de_dust2.bsp":env.REPLAY_PHOTO_BSP,"maps/de_dust2.wad":env.REPLAY_PHOTO_WAD};
assert(env.REPLAY_URL&&env.REPLAY_PHOTO_DEM&&Object.values(files).every(Boolean),"Set REPLAY_URL, REPLAY_PHOTO_DEM/BSP/WAD/MANIFEST");
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--disable-vulkan-surface"]});
const labels=["Camera","Path","Lens","Grade","Clip"];
const ids=["camera","path","lens","grade","gif"];
try{
 for(const [backend,thread,mobile] of JSON.parse(env.REPLAY_PHOTO_CASES||'[["webgl2","worker",false],["webgpu","worker",false],["webgl2","main",true]]')){
  const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},deviceScaleFactor:1,hasTouch:mobile,acceptDownloads:true});
  const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",async route=>{
   const name=route.request().url().split("/stock-assets/v1/")[1],file=files[name];
   if(file)await route.fulfill({status:200,body:await readFile(file),contentType:name.endsWith("json")?"application/json":"application/octet-stream"});
   else await route.fulfill({status:404});
  });
  await p.goto(env.REPLAY_URL);await p.locator("#demo").setInputFiles(env.REPLAY_PHOTO_DEM);
  await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:150000});
  const set=async(id,value)=>p.locator(id).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}));},value);
  await set("#gpuBackend",backend);await set("#renderThread",thread);await p.locator("#view3").click();
  await p.waitForFunction(()=>!!document.querySelector("#view3d").dataset.cameraPose&&!document.querySelector("#photoToggle").disabled,null,{timeout:120000});
  await p.locator("#photoToggle").click();await p.locator("#photoCanvas").waitFor({state:"visible",timeout:120000});
  if(!(await p.locator("#photoSettings").isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();
  const tabs=p.getByRole("tablist",{name:"Photo settings"}).getByRole("tab");
  assert.deepEqual(await tabs.allTextContents(),labels);assert.equal(await tabs.count(),5);
  async function selected(index){
   const attrs=await tabs.evaluateAll(nodes=>nodes.map(n=>({id:n.id,select:n.getAttribute("aria-selected"),tabIndex:n.tabIndex,panel:n.getAttribute("aria-controls"),icon:!!n.querySelector("svg[aria-hidden=true]")})));
   assert.equal(attrs.filter(x=>x.select==="true").length,1);assert.equal(attrs[index].select,"true");
   assert.equal(attrs.filter(x=>x.tabIndex===0).length,1);assert.equal(attrs[index].tabIndex,0);
   for(let i=0;i<attrs.length;i++){assert(attrs[i].icon);const panel=p.locator("#"+attrs[i].panel);assert.equal(await panel.getAttribute("role"),"tabpanel");assert.equal(await panel.getAttribute("aria-labelledby"),attrs[i].id);assert.equal(await panel.isVisible(),i===index);}
   assert.equal(await p.locator('#photoTabs [aria-selected="true"]').getAttribute("data-photo-tab"),ids[index]);
  }
  await selected(0);
  async function checkWorkflow(){
   const stages=await tabs.evaluateAll(nodes=>nodes.map(n=>({connector:getComputedStyle(n,"::before").content,shape:getComputedStyle(n,"::before").clipPath,final:n.classList.contains("photo-tab-destination"),color:getComputedStyle(n).color})));
   assert(stages.slice(0,4).every(s=>s.connector==='""'&&s.shape.startsWith("polygon(")&&!s.final));
   assert(stages[4].final&&stages[4].connector==="none");assert.notEqual(stages[4].color,stages[1].color);
  }
  await checkWorkflow();
  const time=await p.locator("#seek").inputValue(),playing=await p.locator("#play").getAttribute("aria-label");
  if(!mobile){
   await tabs.nth(0).focus();await p.keyboard.press("ArrowRight");await selected(1);assert.equal(await p.evaluate(()=>document.activeElement.id),"photoTab-path");
   await p.keyboard.press("End");await selected(4);await p.keyboard.press("ArrowRight");await selected(0);
   await p.keyboard.press("ArrowLeft");await selected(4);await p.keyboard.press("Home");await selected(0);
   assert.equal(await p.locator("#seek").inputValue(),time);
   await p.keyboard.press("Space");await selected(0);assert.equal(await p.locator("#play").getAttribute("aria-label"),playing);
   await p.keyboard.press("Enter");await selected(0);assert.equal(await p.locator("#photoExport").isDisabled(),false);
   await p.keyboard.press("Tab");assert.equal(await p.evaluate(()=>document.activeElement.id),"photoPage-camera");
  }
  for(const i of [1,2,3,4,0]){
   await tabs.nth(i).click();await selected(i);assert.equal(await p.locator("#photoResolution").isVisible(),i!==4);
   const name=await p.locator("#photoExport").getAttribute("aria-label");
   assert(name.startsWith(i===4?"Export animation":"Export photo PNG"),name);
  }
  if(mobile){
   for(const [w,h] of [[320,568],[568,320],[390,844]]){
    await p.setViewportSize({width:w,height:h});await p.waitForTimeout(100);
    await tabs.nth(2).click();await selected(2);await checkWorkflow();
    const rail=await p.locator("#photoTabs").boundingBox(),boxes=await tabs.evaluateAll(nodes=>nodes.map(n=>[n.clientWidth,n.scrollWidth,n.clientHeight,n.querySelector(".photo-tab-label").getBoundingClientRect().width]));
    assert(rail.width>0);assert(boxes.every(([w,scroll,h,label],i)=>w>=42&&scroll<=w+(i<4?6:1)&&label<=w&&h>=43),JSON.stringify(boxes));
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await p.screenshot({path:path.join(output,`tabs-mobile-${w}x${h}.png`)});
   }
  }else await p.screenshot({path:path.join(output,`tabs-${backend}-${thread}.png`)});
  await tabs.nth(0).click();await selected(0);
  const pending=p.waitForEvent("download",{timeout:120000});await p.locator("#photoExport").click();const download=await pending;
  const filename=path.join(output,`photo-${backend}-${thread}.png`);await download.saveAs(filename);
  assert.equal((await readFile(filename)).subarray(1,4).toString(),"PNG");
  assert.equal(await p.locator("#seek").inputValue(),time);
  assert.deepEqual(errors,[]);
  console.log("PASS Photo tabs ARIA, focus/navigation, all workspace clicks, responsive targets, and real PNG export",backend,thread,mobile);
  await p.close();
 }
}finally{await browser.close();}
