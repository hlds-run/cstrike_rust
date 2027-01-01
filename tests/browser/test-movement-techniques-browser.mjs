import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_KZ);
 await page.waitForFunction(()=>document.querySelector(".movement-technique-status")?.textContent==="KZ events",{},{timeout:120000});
 if(process.env.REPLAY_KZ_BSP){await page.locator("#bsp").setInputFiles(process.env.REPLAY_KZ_BSP);await page.waitForFunction(()=>!document.querySelector("#view3").disabled);await page.locator("#gpuBackend").evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});await page.locator("#view3").click();await page.waitForFunction(()=>document.querySelector("#view3d").dataset.cameraPose!==undefined,null,{timeout:120000});}
 const legend=page.locator("#movementTechniqueLegend"),edge=page.locator('button.timeline-technique-marker[data-kind="edgebug"]');
 assert(await legend.isVisible());assert.equal(await edge.count(),1);
 assert.equal(await edge.getAttribute("data-source"),"candidate");assert.match(await edge.getAttribute("title"),/EdgeBug\? · 02:36.368.*-260 → 0 → -8.*1 HP damage recorded nearby/);
 assert.equal(await page.locator('button.timeline-technique-marker[data-kind="bhop"]').count(),49);
 const filter=legend.getByRole("button",{name:"Jump · 79 markers",exact:true});
 await filter.click();assert.equal(await page.locator('button.timeline-technique-marker[data-kind="jump"]').count(),79);
 await filter.click();assert.equal(await page.locator('button.timeline-technique-marker[data-kind="jump"]').count(),0);
 const target=+await edge.getAttribute("data-time");await edge.click();
 await page.waitForFunction(t=>Math.abs(+document.querySelector("#seek").value-t)<.0001,target);
 await page.screenshot({path:"/tmp/kz-techniques-timeline.png"});
 const ef=legend.getByRole("button",{name:"EdgeBug · 1 markers",exact:true});await ef.click();assert.equal(await edge.count(),0);await ef.click();assert.equal(await edge.count(),1);
 // Zoom, then drag the regular rail independently from exact marker click.
 const b=await edge.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.wheel(0,-150);await page.waitForFunction(()=>+document.querySelector("#timelineViewport").dataset.zoom>1);
 await page.locator("#timelineZoomReset").click();await page.waitForTimeout(100);
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);assert(await legend.isVisible());assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await edge.click();await page.waitForFunction(t=>Math.abs(+document.querySelector("#seek").value-t)<.0001,target);
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);await page.waitForFunction(()=>document.querySelector("#movementTechniqueLegend").hidden&&document.querySelectorAll(".timeline-round").length>0,null,{timeout:120000});
 assert.equal(await page.locator(".timeline-technique-marker").count(),0);assert.deepEqual(errors,[]);
 console.log("PASS actual Highblock marker, filter, exact click seek, zoom, phone and HLTV gating");
}finally{await browser.close();}
