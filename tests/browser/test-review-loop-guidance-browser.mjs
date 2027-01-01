import {chromium} from "playwright";import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 for(const [w,h] of [[1440,900],[390,844]]){
  const page=await browser.newPage({viewport:{width:w,height:h},isMobile:w<600,hasTouch:w<600,deviceScaleFactor:w<600?3:1});const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
  await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
  const base=await page.locator("#seek").evaluate(e=>+e.min),a=base+12,b=a+1.25;
  const seek=async t=>page.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
  const toast=page.locator("#shortcutToast"),prompt=page.locator("#reviewLoopPrompt"),next=page.locator("#reviewLoopNext");
  assert(await prompt.isHidden());await page.keyboard.press("Shift+L");assert.match(await toast.textContent(),/Set A.*Set B|Set A.*and B/);
  await seek(a);
  if(w<600){await page.locator("#mobileMore").tap();await page.locator("#control-tab-review").tap();const group=page.locator("#reviewLoopA").locator("xpath=ancestor::details[1]");if(!(await group.evaluate(e=>e.open)))await group.locator("summary").tap();await page.locator("#reviewLoopA").tap();await page.locator("#controlPanelClose").tap();}
  else{await page.keyboard.press("Shift+I");}
  assert(await prompt.isVisible());assert.match(await next.textContent(),/Set B · Shift\+O/);assert.match(await toast.textContent(),/Set B: Shift\+O/);
  await seek(b);await next.click();assert.match(await next.textContent(),/Repeat · Shift\+L/);assert.match(await toast.textContent(),/Shift\+L to repeat/);
  await next.click();assert.equal(await page.locator("#reviewLoopRange").getAttribute("data-enabled"),"true");assert.match(await toast.textContent(),/Space to play.*Shift\+L to stop/);assert.match(await next.textContent(),/Stop · Shift\+L/);
  if(w>=600){
    // Zoom around the selection. Actual pointer drags operate on the full
    // scrolled rail coordinate system without scrubbing the playhead.
    const timeline=page.locator("#timelineViewport");const rect=await timeline.boundingBox();
    await page.mouse.move(rect.x+rect.width*.02,rect.y+rect.height*.5);await page.mouse.wheel(0,-1200);await page.waitForTimeout(100);
    const rail=page.locator("#timelineRail"),range=page.locator("#reviewLoopRange");
    await timeline.evaluate((e,t)=>{const rail=document.querySelector("#timelineRail"),start=+document.querySelector("#seek").min,end=+document.querySelector("#seek").max;e.scrollLeft=(t-start)/(end-start)*rail.clientWidth-e.clientWidth/2;},a);
    const before=await range.evaluate(e=>[parseFloat(e.style.left),parseFloat(e.style.width)]);
    const geom=await rail.boundingBox(),grip=await page.locator(".review-loop-grip").boundingBox();assert(grip&&geom);
    await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.mouse.move(grip.x+grip.width/2+40,grip.y+grip.height/2,{steps:5});await page.mouse.up();
    const moved=await range.evaluate(e=>[parseFloat(e.style.left),parseFloat(e.style.width)]);assert(moved[0]>before[0]+.001);assert(Math.abs(moved[1]-before[1])<.00001);
    const edge=await page.locator(".review-loop-edge[data-edge=b]").boundingBox();await page.mouse.move(edge.x+edge.width/2,edge.y+edge.height/2);await page.mouse.down();await page.mouse.move(edge.x+edge.width/2+20,edge.y+edge.height/2,{steps:5});await page.mouse.up();
    const resized=await range.evaluate(e=>[parseFloat(e.style.left),parseFloat(e.style.width)]);assert(resized[1]>moved[1]);assert.equal(await range.getAttribute("data-enabled"),"true");
    // restore original interval using direct explicit marks.
    await page.locator("#reviewLoopPromptClear").click();await seek(a);await page.keyboard.press("Shift+I");await seek(b);await next.click();await next.click();
    await page.locator("#timelineZoomReset").click();await page.screenshot({path:"/tmp/ab-guided-actual.png"});
  }

  await page.locator("#play").click();await page.waitForFunction(({a,b})=>{const t=+document.querySelector("#seek").value;if(window.loopBefore!==undefined&&t<window.loopBefore-.15)window.loopWraps=(window.loopWraps||0)+1;window.loopBefore=t;return window.loopWraps>=1&&t>=a&&t<b;},{a,b},{timeout:20000});await page.locator("#play").click();
  await page.keyboard.press("Shift+L");assert.equal(await page.locator("#reviewLoopRange").getAttribute("data-enabled"),"false");assert.match(await toast.textContent(),/repeat off/);
  await page.locator("#reviewLoopPromptClear").click();assert(await prompt.isHidden());assert.deepEqual(errors,[]);
  console.log("PASS guided Set A/B, Repeat/Stop, keyboard notices and real looping on",w,h);await page.close();
 }
}finally{await browser.close();}
