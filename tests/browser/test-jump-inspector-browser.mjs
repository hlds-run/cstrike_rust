import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);
 async function load(file,t){
  await page.locator("#demo").setInputFiles(file);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
  await seek(t);
 }
 async function seek(t){await page.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);}
 async function openGroup(mobile=false){
  if(mobile)await page.locator("#mobileMore").click();else await page.locator("#observerSettings>summary").click();
  await page.locator("#control-tab-review").click();
  const group=page.locator("details[data-review-group=jumps]");if(!(await group.evaluate(e=>e.open)))await group.locator("summary").click();
 }
 await load(process.env.REPLAY_KZ,711.7);
 if(process.env.REPLAY_KZ_BSP){await page.locator("#bsp").setInputFiles(process.env.REPLAY_KZ_BSP);await page.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:90000});}
 if(process.env.REPLAY_3D){await page.locator("#gpuBackend").evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});await page.locator("#view3").click();await page.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-711.7)<.05,null,{timeout:120000});}
 await page.locator("#profile-review").click();await openGroup();
 await page.locator("#jumpOverlayToggle").check();await page.locator("#controlPanelClose").click();
 const compact=page.locator("#jumpCompact");await compact.waitFor({state:"visible"});
 assert.match(await compact.innerText(),/214\.5/);assert.match(await compact.innerText(),/89%/);
 await page.screenshot({path:"/tmp/jump-compact-actual.png"});
 await page.locator("#jumpCompactDetails").click();
 const detail=page.locator("#jumpInspector");await page.locator("#jumpGraph").waitFor();
 const desk=await detail.boundingBox(),video=await page.locator(".field").boundingBox();assert(desk&&video&&video.height>240&&video.width>500&&desk.x>=video.x+video.width-2,JSON.stringify({desk,video}));
 assert.match(await detail.innerText(),/69\.1/);assert.match(await detail.innerText(),/85%/);assert.match(await detail.innerText(),/80 stored air samples/);
 assert.equal(await detail.locator("tbody tr").count()>4,true);
 assert.match(await detail.innerText(),/A\+D 30 ms/);
 const overlap=await detail.locator('svg rect[data-overlap="true"]').evaluateAll(els=>els.map(e=>({x:e.getAttribute("x"),w:e.getAttribute("width"),y:+e.getAttribute("y"),h:+e.getAttribute("height"),key:e.dataset.key,fill:e.getAttribute("fill")})));
 assert(overlap.length>=2&&overlap.length%2===0);
 for(let i=0;i<overlap.length;i+=2){const [a,b]=overlap.slice(i,i+2);assert.equal(a.x,b.x);assert.equal(a.w,b.w);assert.equal(a.h+b.h,15);assert.equal(b.y,a.y+a.h);assert.deepEqual(new Set([a.key,b.key]),new Set(["A","D"]));assert.deepEqual(new Set([a.fill,b.fill]),new Set(["#77b8fb","#e8b66d"]));}
 assert.equal(await detail.locator('svg rect[fill="#e790a4"]').count(),0);

 const recordedHUD=detail.locator(".jump-recorded-hud");assert(await recordedHUD.isVisible());await recordedHUD.locator("summary").click();assert.match(await recordedHUD.innerText(),/Up StandUp Bhop Distance: 182\.828979/);await recordedHUD.locator("summary").click();
 const seekBefore=Number(await page.locator("#seek").inputValue());
 await page.locator("#jumpGraph").focus();await page.keyboard.press("Home");
 const clock=Number(await page.locator("#seek").inputValue());assert(Math.abs(clock-709.88054)<.04,clock);
 assert(clock<seekBefore);
 const slider=page.locator("#jumpGraph"),sample=()=>slider.evaluate(e=>({i:+e.getAttribute("aria-valuenow"),time:+e.dataset.sampleTime}));
 await page.waitForFunction(t=>Math.abs(+document.querySelector("#jumpGraph").dataset.sampleTime-t)<.03,clock);
 // Physical Б/Ю keys must work even when the inspector's slider owns focus.
 await page.locator("#speed").evaluate(e=>{e.value="1";e.dispatchEvent(new Event("change",{bubbles:true}));});
 await slider.focus();await page.keyboard.press("Period");
 await page.waitForFunction(()=>+document.querySelector("#jumpGraph").getAttribute("aria-valuenow")>0);const stepped=await sample();
 assert(stepped.time>clock);
 await page.keyboard.press("Comma");await page.waitForFunction(i=>+document.querySelector("#jumpGraph").getAttribute("aria-valuenow")<i,stepped.i);
 await slider.focus();for(let i=0;i<30;i++)await page.keyboard.press("ArrowRight");await page.waitForFunction(()=>+document.querySelector("#jumpGraph").getAttribute("aria-valuenow")>15);
 const middle=await sample();assert(Math.abs(middle.time-(clock+.30))<.03);
 await page.locator("#jumpLoop").click();assert.match(await page.locator("#reviewLoopStatus").textContent(),/1\.79\d s/);
 await page.waitForFunction(()=>+document.querySelector("#jumpGraph").getAttribute("aria-valuenow")===0);
 await page.evaluate(()=>{window.jumpTrace=[];new MutationObserver(()=>{const e=document.querySelector("#jumpGraph");if(e)window.jumpTrace.push(+e.getAttribute("aria-valuenow"))}).observe(document.querySelector("#jumpInspector"),{attributes:true,attributeFilter:["data-sample-time"]});});
 await page.locator("#play").click();
 await page.waitForFunction(()=>{const a=window.jumpTrace;return a.some((v,i)=>i>0&&a[i-1]>v+10)&&a.some(v=>v>20);},null,{timeout:10000});
 await page.locator("#play").click();
 // Keep the footer fixed across the different-length previous/next jumps.
 const footer=await detail.locator(".jump-nav").boundingBox();
 await page.locator("#jumpNext").click();await page.waitForFunction(()=>!document.querySelector("#jumpNext").disabled);
 const nextTime=Number(await page.locator("#seek").inputValue());assert(nextTime>clock);
 await page.waitForFunction(()=>document.querySelector(".jump-inspector-body").scrollTop===0);
 const footerNext=await detail.locator(".jump-nav").boundingBox();assert(Math.abs(footer.y-footerNext.y)<=1&&Math.abs(footer.x-footerNext.x)<=1,JSON.stringify({footer,footerNext}));
 await page.locator("#jumpPrev").click();await page.waitForFunction(()=>!document.querySelector("#jumpPrev").disabled);assert(Math.abs(Number(await page.locator("#seek").inputValue())-clock)<.03);
 const footerPrev=await detail.locator(".jump-nav").boundingBox();assert(Math.abs(footer.y-footerPrev.y)<=1);
 await page.screenshot({path:"/tmp/jump-inspector-actual.png"});
 // Lift a docked panel by its header, drag into the viewport, then dock.
 const head=await page.locator("#jumpInspectorGrip").boundingBox();
 await page.mouse.move(head.x+head.width/2,head.y+head.height/2);await page.mouse.down();await page.mouse.move(160,220,{steps:8});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector("#jumpInspector").dataset.floating==="true");
 const moved=await detail.boundingBox(),viewer=await page.locator("#viewer").boundingBox();assert(moved.x>=viewer.x-1&&moved.y>=viewer.y-1&&moved.x<desk.x,JSON.stringify({moved,viewer,desk}));
 await page.locator("#jumpInspectorDock").click();await page.waitForFunction(()=>document.querySelector("#jumpInspector").dataset.floating!=="true");
 // Real fullscreen: reserved transport, drag, fixed footer, keyboard frame step.
 await page.locator("#fullscreen").click();
 await page.waitForFunction(()=>document.fullscreenElement===document.querySelector("#viewer")||document.querySelector("#viewer").classList.contains("immersive"));
 await page.waitForTimeout(300);
 const ff=await detail.boundingBox(),transport=await page.locator("#viewer .controls").boundingBox();
 assert(ff.y+ff.height<=transport.y+1,JSON.stringify({ff,transport}));
 const g=await page.locator("#jumpInspectorGrip").boundingBox();await page.mouse.move(g.x+g.width/2,g.y+g.height/2);await page.mouse.down();await page.mouse.move(90,95,{steps:10});await page.mouse.up();
 const movedFull=await detail.boundingBox();assert(movedFull.x<ff.x&&movedFull.y<=ff.y,JSON.stringify({ff,movedFull}));
 const navFull=await detail.locator(".jump-nav").boundingBox();
 await page.locator("#jumpNext").click();await page.waitForFunction(()=>!document.querySelector("#jumpNext").disabled);
 await page.waitForFunction(()=>document.querySelector(".jump-inspector-body").scrollTop===0);
 const navFullNext=await detail.locator(".jump-nav").boundingBox();assert(Math.abs(navFull.y-navFullNext.y)<=1&&Math.abs(navFull.x-navFullNext.x)<=1);
 await page.screenshot({path:"/tmp/jump-inspector-fullscreen-moved.png"});
 await page.locator("#fullscreen").click();await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector("#viewer").classList.contains("immersive"));
 await page.locator("#jumpInspectorClose").click();await seek(711.7);await compact.waitFor();
 for(const [w,h] of [[390,844],[844,390],[568,320]]){
  await page.setViewportSize({width:w,height:h});await page.waitForFunction(p=>!!document.querySelector("#jumpCompact")?.closest("#reviewTelemetryTray")===p,w<h);await compact.waitFor({state:"visible"});
  const rect=await compact.boundingBox(),field=await page.locator(".field").boundingBox();
  assert(rect&&field,JSON.stringify({rect,field,w,h}));
  if(w<h)assert(rect.y>=field.y+field.height-1,"portrait tray below video");
  else assert(rect.x+rect.width<field.x+field.width/2,"does not cover reticle");
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page overflow "+w);
  console.log("compact bounds",w,h,rect);
 }
 await page.setViewportSize({width:390,height:844});await page.locator("#jumpCompactDetails").click();await page.locator("#jumpGraph").waitFor();
 const mob=await detail.boundingBox(),mv=await page.locator(".field").boundingBox();assert(mob&&mv&&mob.y>=mv.y+mv.height-1,JSON.stringify({mob,mv}));
 await page.screenshot({path:"/tmp/jump-inspector-mobile.png"});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.locator("#jumpInspectorClose").click();await page.setViewportSize({width:1440,height:900});
 await page.locator("#profile-match").click();assert(!(await compact.isVisible()));assert(!(await detail.isVisible()));
 await load(process.env.REPLAY_DEM,178.7);await page.locator("#profile-review").click();await openGroup();
 assert(await page.locator("#jumpInspectorOpen").isDisabled());assert(await page.locator("#jumpMovementFallback").isVisible());assert(!(await compact.isVisible()));
 assert.deepEqual(errors,[]);
 console.log("PASS actual KZ POV compact/expanded metrics, exact sample seek, next/previous, A–B repeat, responsive, HLTV evidence gating");
}finally{await browser.close();}
