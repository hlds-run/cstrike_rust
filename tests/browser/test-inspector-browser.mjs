import {chromium} from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const {REPLAY_DEM,REPLAY_POV,REPLAY_URL}=process.env;
assert(REPLAY_DEM);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:["--no-sandbox"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  // Inspector is independent of assets and 3D rendering.
  await page.route("**/stock-assets/v1/**",r=>r.fulfill({status:404}));
  await page.goto(REPLAY_URL||"http://127.0.0.1:8080/");
  await page.locator("#demo").setInputFiles(REPLAY_DEM);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:90000});
  if(!(await page.locator("#protocolToggle").isVisible()))await page.locator("#mobileMore").click();await page.locator("#protocolToggle").click();
  assert(await page.locator("#protocolDialog").isVisible());
  await page.locator("#protocolGroup").selectOption("Temp entity");
  await page.locator("#protocolFilter").fill("TE_SPARKS");
  assert.equal(await page.locator("#protocolRows tr").count(),1);
  assert.match(await page.locator("#protocolRows tr").innerText(),/4,699/);
  await page.getByRole("button",{name:/TE_SPARKS/}).click();
  await page.waitForFunction(()=>document.querySelectorAll("#protocolOccurrences button").length===100);
  await page.locator("#protocolNext").click();
  await page.waitForFunction(()=>document.querySelector("#protocolOccurrenceSummary").textContent.startsWith("101"));
  await page.locator("#protocolPrev").click();
  await page.waitForFunction(()=>document.querySelector("#protocolOccurrenceSummary").textContent.startsWith("1–100"));
  await page.screenshot({path:"/tmp/replay-inspector-desktop.png"});
  const before=await page.locator("#seek").inputValue();
  await page.locator("#protocolOccurrences button:not([disabled])").first().click();
  assert(!(await page.locator("#protocolDialog").isVisible()));
  assert.notEqual(await page.locator("#seek").inputValue(),before);
  await page.setViewportSize({width:390,height:844});
  if(!(await page.locator("#protocolToggle").isVisible()))await page.locator("#mobileMore").click();await page.locator("#protocolToggle").click();
  await page.screenshot({path:"/tmp/replay-inspector-mobile.png"});
  assert(await page.locator("#protocolDialog").evaluate(e=>e.getBoundingClientRect().width<=innerWidth));
  await page.keyboard.press("Escape");assert(!(await page.locator("#protocolDialog").isVisible()));
  if(REPLAY_POV){
    await page.locator("#demo").setInputFiles(REPLAY_POV);
    await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:90000});
    if(!(await page.locator("#protocolToggle").isVisible()))await page.locator("#mobileMore").click();await page.locator("#protocolToggle").click();
    await page.locator("#protocolGroup").selectOption("Demo record");
    assert(await page.locator("#protocolRows tr").count()>0);
    assert.equal(await page.locator("#protocolFilter").inputValue(),"");
    await page.getByRole("button",{name:/Weapon animation/}).click();
    await page.waitForFunction(()=>document.querySelector("#protocolOccurrenceSummary").textContent.includes("of"));
    assert.equal(await page.locator("#protocolNext").isDisabled(),true);
    assert(await page.locator(".protocol-occurrence>button").first().isDisabled());
    assert((await page.locator(".protocol-occurrence>button").first().innerText()).includes("File"));
    await page.locator(".protocol-occurrence summary").first().click();
    const animation=JSON.parse(await page.locator(".protocol-occurrence pre").first().textContent());assert.equal(animation.animation,14);assert.equal(animation.body,2);assert.equal(animation.directoryEntry,1);
    await page.screenshot({path:"/tmp/replay-demo-file-mobile.png"});
    const pending=page.waitForEvent("download");await page.locator("#protocolExport").click();const downloaded=await pending;
    const json=JSON.parse(await fs.readFile(await downloaded.path(),"utf8"));assert.equal(json.occurrences[0].clock,"demoFile");assert.equal(json.occurrences[0].seekable,false);assert.deepEqual(json.occurrences[0].records[0].fields,animation);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS: actual HLTV inventory, paging, seek, mobile, new POV reset, no browser errors");
}finally{await browser.close();}
