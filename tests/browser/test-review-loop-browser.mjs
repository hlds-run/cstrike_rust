import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
const errors=[];
try{
 for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:568,height:320}]){
  const page=await browser.newPage({viewport,deviceScaleFactor:viewport.width<600?3:1,isMobile:viewport.width<600,hasTouch:viewport.width<600});
  page.on("pageerror",e=>errors.push(e.message));
  // The actual DEM decoder works independently of map/assets.
  await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
  await page.goto(process.env.REPLAY_URL);
  await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
  const bounds=await page.locator("#seek").evaluate(e=>[+e.min,+e.max]);
  const a=bounds[0]+10,b=a+1.25;
  const seek=async t=>page.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
  const open=async()=>{if(viewport.width<600)await page.locator("#mobileMore").click();else await page.locator("#observerSettings>summary").click();await page.locator("#control-tab-review").click();};
  await seek(a);await open();await page.locator("#reviewLoopA").click();
  assert.equal(await page.locator("#reviewLoopToggle").isDisabled(),true);
  assert.equal(await page.locator(".review-loop-edge[data-edge=a]").isVisible(),true);
  await page.locator("#controlPanelClose").click();
  await seek(b);await open();await page.locator("#reviewLoopB").click();
  assert.equal(await page.locator("#reviewLoopToggle").isDisabled(),false);
  assert.match(await page.locator("#reviewLoopStatus").textContent(),/1.250 s/);
  await page.locator("#reviewLoopToggle").click();
  assert.equal(await page.locator("#reviewLoopRange").getAttribute("data-enabled"),"true");
  assert(Math.abs(+(await page.locator("#seek").inputValue())-a)<.01);
  const rect=await page.locator("#controlPanel").boundingBox();assert(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width+1&&rect.y+rect.height<=viewport.height+1);
  await page.locator("#controlPanelClose").click();
  await page.locator("#speed").selectOption("4");
  await page.locator("#play").click();
  // Detect two backward discontinuities from B to A, not just a paused range.
  await page.waitForFunction(({a,b})=>{const el=document.querySelector("#seek"),t=+el.value;if(globalThis.lastReviewT!==undefined&&t<globalThis.lastReviewT-.1)globalThis.reviewWraps=(globalThis.reviewWraps||0)+1;globalThis.lastReviewT=t;return (globalThis.reviewWraps||0)>=2&&t>=a&&t<b;},{a,b},{timeout:20000,polling:10});
  await page.locator("#play").click();
  // An intentional seek outside A–B cancels repeat, not the selection.
  await seek(b+5);assert.equal(await page.locator("#reviewLoopRange").getAttribute("data-enabled"),"false");
  await open();await page.locator("#reviewLoopClear").click();assert.equal(await page.locator("#reviewLoopRange").isVisible(),false);await page.locator("#controlPanelClose").click();
  if(viewport.width>=600){
   // Pointer seeking deliberately focuses the hidden accessible range input.
   await seek(a);await page.locator("#seek").focus();await page.keyboard.press("Shift+I");
   await seek(b);await page.locator("#seek").focus();await page.keyboard.press("Shift+O");await page.keyboard.press("Shift+L");
   assert.equal(await page.locator("#reviewLoopRange").getAttribute("data-enabled"),"true");
  }
  await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
  await open();assert.equal(await page.locator("#reviewLoopToggle").isDisabled(),true);assert.equal(await page.locator("#reviewLoopRange").isVisible(),false);
  console.log("PASS actual DEM decode + A/B marks, repeat, seek, reset:",viewport);
  await page.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
