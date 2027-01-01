import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));
 await p.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await p.goto(process.env.REPLAY_URL);
 async function load(file,t){
  await p.locator("#demo").setInputFiles(file);
  await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
  await seek(t);
 }
 async function seek(t){await p.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);}
 async function tab(){if(!(await p.locator("#scoreboard").isVisible()))await p.locator("#scoreboardToggle").click();}
 await load(process.env.REPLAY_POV,1409.172);await tab();
 const cell=p.locator(".scoreboard-adr[data-adr-reports]");
 await p.waitForFunction(()=>document.querySelector(".scoreboard-adr[data-adr-reports]")?.textContent==="127.2",null,{timeout:90000});
 assert.equal(await cell.count(),1,"one owner only");
 assert.equal(await cell.getAttribute("data-adr-reports"),"5");
 assert.match(await cell.getAttribute("title"),/636 damage \/ 5 reported/);
 console.log("owner",await cell.locator("..").locator("td").first().textContent(),"ADR",await cell.textContent());
 await seek(1375);await p.waitForFunction(()=>document.querySelector(".scoreboard-adr[data-adr-reports]")?.textContent==="153.8*",null,{timeout:30000});assert.match(await cell.getAttribute("title"),/4\/5/);
 await seek(1320.96);await p.waitForFunction(()=>document.querySelector(".scoreboard-adr[data-adr-reports]")?.textContent==="153.8");assert.equal(await cell.getAttribute("data-adr-reports"),"4");
 await seek(1409.172);await p.waitForFunction(()=>document.querySelector(".scoreboard-adr[data-adr-reports]")?.textContent==="127.2");
 await p.screenshot({path:"/tmp/fastcup-adr-real.png"});
 await seek(3445.0);await p.waitForFunction(()=>document.querySelector(".scoreboard-adr[data-adr-reports]")?.textContent==="93.8");assert.equal(await cell.getAttribute("data-adr-reports"),"34");
 await seek(1409.172);await p.waitForFunction(()=>document.querySelector(".scoreboard-adr[data-adr-reports]")?.textContent==="127.2");
 await p.locator("#scoreboardToggle").click();
 // Observe a different live player: the central card must not carry the
 // recorded client's ADR even though the TAB scoreboard still does.
 const other=p.locator(".player:not([data-slot='1']):not([disabled])").first();if(await other.count()){await other.click();assert.equal(await p.locator(".follow-adr").count(),0);}
 await load(process.env.REPLAY_DEM,178.7);await tab();await p.waitForFunction(()=>document.querySelector("#scoreboardRows .scoreboard-player-row"));
 assert.equal(await p.locator(".scoreboard-adr").count(),0);assert(!(await p.locator("#scoreboardColumns").innerText()).includes("ADR"));
 assert.deepEqual(errors,[]);
 console.log("PASS actual FASTCUP POV 34 reports, exact time/reverse coverage, owner-only scoreboard, no ADR on HLTV");
}finally{await browser.close();}
