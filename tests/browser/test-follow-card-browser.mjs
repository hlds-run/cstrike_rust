import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
import {examples} from "../../src/browser/playback/replay-examples.js";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const url=process.env.REPLAY_URL,assets=process.env.REPLAY_ASSETS;assert(url&&assets);
async function routeAssets(page){await page.route(root+"**",async route=>{const p=route.request().url().slice(root.length),body=await fs.readFile(assets+"/"+p).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});}
async function inspect(page){
 return page.locator("#observedPlayer").evaluate(card=>{
  const q=s=>card.querySelector(s),box=e=>e?.getBoundingClientRect().toJSON(),view=document.querySelector("#viewer").getBoundingClientRect(),left=document.querySelector("#rosterCT"),right=document.querySelector("#rosterT");
  const visible=e=>e&&e.getClientRects().length&&getComputedStyle(e).display!=="none";
  const bar=s=>{const e=q(s);return {known:e?.dataset.known,width:e?.querySelector(".follow-bar-fill")?.style.width,title:e?.title}};
  return {name:q("#observedName")?.textContent,hp:q(".follow-hp")?.textContent,hpBar:bar(".follow-health-bar"),
   armor:q(".metric.armor")?.textContent,adr:q(".follow-adr")?.textContent,kd:q(".metric.kd")?.textContent,ammo:q(".metric.ammo")?.textContent,
   ammoSource:q(".metric.ammo")?.dataset.clipSource,ammoBar:bar(".follow-ammo-bar"),team:q(".follow-team-badge")?.textContent,
   money:q(".money")?.textContent,weapon:q(".follow-equipment .weapon-glyph")?.getAttribute("aria-label"),
   inventory:q(".follow-gear-items")?.dataset.inventory,gear:[...card.querySelectorAll(".follow-gear-items .weapon-glyph")].map(e=>e.getAttribute("aria-label")),
   unknown:q(".follow-gear-unknown")?.textContent,helmet:!!q(".armor .weapon-glyph"),actions:!!q("#playerActions:not([hidden])"),
   card:box(card),left:box(q(".follow-left")),right:box(q(".follow-right")),badge:box(q(".follow-team-badge")),
   viewWidth:view.width,overflow:q("#observedStats")?.scrollWidth-q("#observedStats")?.clientWidth,
   rosterLeft:visible(left)?box(left):null,rosterRight:visible(right)?box(right):null,position:getComputedStyle(card).position};
 });
}
async function layout(page,label){
 for(const [w,h] of [[1440,900],[390,844],[844,390],[568,320]]){
  await page.setViewportSize({width:w,height:h});await page.waitForTimeout(100);if(label==="known-fixture")await page.locator("#observedPlayer").evaluate(c=>c.hidden=false);
  const x=await inspect(page);assert(x.card.width>100&&x.card.height>20);assert(x.overflow<=1,label+" horizontal overflow "+JSON.stringify(x));
  assert(x.left.right<=x.badge.left+1&&x.badge.right<=x.right.left+1,"left/badge/right distinct");
  if(x.position==="absolute"&&x.rosterLeft&&x.rosterRight){assert(x.rosterLeft.right<=x.card.left+2&&x.card.right<=x.rosterRight.left+2,label+" overlap "+JSON.stringify(x));}
  await page.locator("#observedPlayer").screenshot({path:`/tmp/follow-card-${label}-${w}x${h}.png`});
  console.log("layout",label,w,h,Math.round(x.card.width),Math.round(x.card.height),x.team,x.hp,x.ammo,x.ammoBar,x.inventory);
 }
}
try {
 const fixture=await browser.newPage({viewport:{width:1440,height:900}});await routeAssets(fixture);await fixture.goto(url);
 await fixture.evaluate(async()=>{
  const {renderFollowDetails}=await import("../../src/browser/ui/replay-ui.js"),viewer=document.querySelector("#viewer"),card=document.querySelector("#observedPlayer"),stats=document.querySelector("#observedStats"),name=document.querySelector("#observedName");
  viewer.dataset.hudMode="broadcast";card.hidden=false;name.textContent="f a n 1 c h";
  const p={slot:9,team:"CT",health:63,armor:100,helmet:true,weapon:"models/p_awp.mdl",weaponId:18,clip:7,clipSource:"CurWeapon",ammo:10,ammoSource:"AmmoX",inventory:["awp","usp","knife","flashbang","hegrenade"],flags:8,account:1895};
  const action=document.createElement("div");action.id="playerActions";action.hidden=true;card.append(action);
  renderFollowDetails(stats,p,{kills:6,deaths:7});const originalName=document.querySelector("#observedName");
  // Unknown values remain unknown; no helmet/gear/capacity fabricated.
  renderFollowDetails(stats,{...p,team:"TERRORIST",armor:null,helmet:null,clip:null,clipSource:null,ammo:null,ammoSource:null,inventory:null,flags:0},{kills:6,deaths:7});
  if(stats.querySelector(".follow-ammo-bar").dataset.known!=="false"||stats.querySelector(".follow-ammo-bar .follow-bar-fill")||stats.querySelector(".armor .weapon-glyph")||stats.querySelector(".follow-gear-items").dataset.inventory!=="partial")throw Error("fictitious equipment");
  renderFollowDetails(stats,null,null);if(document.querySelector("#observedName")!==originalName||!card.contains(action))throw Error("lost persistent name or player actions");
  renderFollowDetails(stats,p,{kills:6,deaths:7});if(document.querySelector("#observedName")!==originalName||!card.contains(action))throw Error("lost persistent node");
 });
 let x=await inspect(fixture);assert.equal(x.name,"f a n 1 c h");assert.equal(x.hp,"63");assert.equal(x.hpBar.width,"63%");assert.equal(x.ammo,"7 / 10");assert.equal(x.ammoBar.width,"70%");assert.match(x.armor,/^Armor 100/);assert(x.helmet);assert.equal(x.adr,undefined);assert.equal(x.team,"CT");assert.equal(x.money,"$1,895");assert(x.gear.some(s=>/Knife/i.test(s)));
 await layout(fixture,"known-fixture");await fixture.close();

 for(const [label,file,map,slot,time,expectedHP] of [["train",process.env.REPLAY_TRAIn||process.env.REPLAY_TRAIN,"de_train",9,1640.1,63],["dust2",process.env.REPLAY_DUST2,"de_dust2",7,100,100]]){
  assert(file);
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));await routeAssets(page);
  await page.addInitScript(()=>{window.replayMessages=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==="load")this.addEventListener("message",e=>{if(e.data.kind==="loaded")window.replayMessages.push("loaded")});return post.call(this,m,...a);};});
  await page.goto(url);await page.locator("#demo").setInputFiles(file);
  await page.waitForFunction(m=>window.replayMessages.includes("loaded")&&document.querySelector("#mapname").textContent===m&&!document.querySelector("#view3").disabled,map,{timeout:180000});
  await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},time);
  await page.locator(`.player[data-slot="${slot}"]`).click();await page.locator("#view3").click();
  await page.waitForFunction(expected=>document.querySelector("#observedStats .follow-hp")?.textContent===String(expected)&&document.querySelector("#view3d").dataset.cameraPose,expectedHP,{timeout:90000});
  x=await inspect(page);console.log("actual",label,x.name,x.hp,x.weapon,x.kd,x.money,x.gear);
  assert.equal(x.hpBar.width,expectedHP+"%");assert.equal(x.ammo,"— / —");assert.equal(x.armor,"Armor —");assert.equal(x.adr,undefined);assert.equal(x.ammoBar.known,"false");assert.equal(x.inventory,"partial");assert(!x.helmet);
  if(label==="train"){assert.equal(x.name,"f a n 1 c h");assert.equal(x.money,"$1,895");assert(x.gear.some(s=>/defus/i.test(s)));}
  await layout(page,label);
  await page.setViewportSize({width:1440,height:900});await page.keyboard.press("k");await page.waitForFunction(()=>document.querySelector("#observedPlayer #playerActions:not([hidden])"));
  await page.locator("#seek").evaluate((e,t)=>{e.value=t+1;e.dispatchEvent(new Event("input",{bubbles:true}));},time);await page.waitForTimeout(300);
  assert(await page.locator("#observedPlayer #playerActions").isVisible());await page.locator("#observedPlayer").screenshot({path:`/tmp/follow-card-${label}-actions.png`});
  assert.deepEqual(errors,[]);await page.close();
 }
 // Actual local POV uses packet-recorded values (including explicit 0 armor).
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));await routeAssets(page);
 const kz=examples.find(x=>x.id==="kz-highblock");
 const paths=new Map([[kz.demo.url,process.env.REPLAY_KZ+"/kz_ea_highblock.dem"],[kz.bsp.url,process.env.REPLAY_KZ+"/kz_ea_highblock.bsp"],...kz.sky.map(a=>[a.url,process.env.REPLAY_KZ+"/skies/"+a.url.split("/").at(-1)])]);
 for(const [remote,local] of paths)await page.route(remote,async route=>route.fulfill({body:await fs.readFile(local),headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}));
 await page.goto(new URL("?example=kz-highblock&paused=1",url).href);
 await page.waitForFunction(()=>document.querySelector("#mapname").textContent==="kz_ea_highblock"&&document.querySelector("#view3d").dataset.cameraPose,null,{timeout:120000});
 async function seek(t,txt,percent,source){await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);await page.waitForFunction(([txt,source])=>document.querySelector("#observedStats .metric.ammo")?.textContent===txt&&document.querySelector("#observedStats .metric.ammo")?.dataset.clipSource===source,[txt,source],{timeout:30000});const x=await inspect(page);assert.equal(x.ammoBar.width,percent);assert.equal(x.armor,"Armor 0");assert.equal(x.inventory,"recorded");assert(x.gear.some(s=>/Knife/i.test(s)));assert.equal(x.adr,undefined);return x;}
 await seek(688,"12 / 24","100%","CurWeapon");
 await seek(756.31,"11 / 24","91.6667%","weapon_data_t");
 await seek(781.78,"6 / 24","50%","CurWeapon");assert(await page.locator("#observedStats").getByText("Reloading",{exact:true}).isVisible());
 await layout(page,"kz-local");assert.deepEqual(errors,[]);await page.close();
 console.log("PASS known typed HUD, real Fastcup/Dust II HLTV missing semantics, local POV ammo/armor/gear, desktop/mobile and K overlay");
}finally{await browser.close();}
