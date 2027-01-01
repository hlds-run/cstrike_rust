import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);
 async function load(file,t){
  await page.locator("#demo").setInputFiles(file);
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
  await page.locator("#seek").evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
 }
 await load(process.env.REPLAY_POV,4974.084863281316);
 await page.locator("#profile-review").click();
 await page.locator("#observerSettings>summary").click();
 await page.locator("#control-tab-review").click();
 await page.locator("details[data-review-group=movement]>summary").click();
 await page.locator("#movementTelemetryToggle").check();
 await page.locator("#controlPanelClose").click();
 await page.waitForFunction(()=>document.querySelector("#movementTelemetry").dataset.source==="recorded");
 const panel=page.locator("#movementTelemetry");
 assert(Math.abs(Number(await panel.getAttribute("data-speed"))-251.0586)<.1);
 assert.equal(await panel.getAttribute("data-fog"),"4");
 assert.equal(await panel.locator('[data-movement-value="fog"]').getAttribute("data-quality"),"poor");
 assert.equal(await panel.getAttribute("data-last-fog"),"4");
 for(const [w,h] of [[1440,900],[390,844],[568,320]]){
  await page.setViewportSize({width:w,height:h});
  const rect=await panel.boundingBox(),field=await page.locator(".field").boundingBox();
  if(w<h){assert(rect&&field&&rect.y>=field.y+field.height-1,"portrait tray below video");}else{assert(rect&&field&&rect.x>=field.x-1&&rect.y>=field.y-1&&rect.x+rect.width<=field.x+field.width+1&&rect.y+rect.height<=field.y+field.height+1,JSON.stringify({rect,field,w,h}));assert(rect.x>field.x+field.width/2,"panel obstructs center");}
  console.log("Movement bounds PASS",w,h,rect);
 }
 await page.setViewportSize({width:1440,height:900});
 await page.locator("#profile-match").click();assert(!(await panel.isVisible()));
 await page.locator("#profile-review").click();await page.waitForFunction(()=>document.querySelector("#movementTelemetry").dataset.source==="recorded");
 await load(process.env.REPLAY_DEM,178.7);
 await page.locator(".player[data-slot='5']:not([disabled])").click();
 await page.waitForFunction(()=>document.querySelector("#movementTelemetry").dataset.source==="derived"&&Math.abs(Number(document.querySelector("#movementTelemetry").dataset.speed)-228.383)<.1,null,{timeout:30000});
 assert.equal(await panel.getAttribute("data-fog"),"");
 assert.equal(await panel.getAttribute("data-ground"),"");
 assert.deepEqual(errors,[]);
 console.log("PASS actual POV and HLTV movement overlay, profile isolation, mobile bounds and FOG omission");
}finally{await browser.close();}
