import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {examples} from "../../src/browser/playback/replay-examples.js";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/",
 url=process.env.REPLAY_URL??"http://127.0.0.1:8782/";
const example=examples.find(x=>x.id==="navi-fx-dust2");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const errors=[];
const boxes=async page=>page.evaluate(()=>{
 const sels={viewer:"#viewer",field:".field",scoreline:".scoreline",ct:"#rosterCT",t:"#rosterT",radar:"#radarBox",feed:"#feed",director:"#directorIndicator",follow:"#observedPlayer",controls:".controls",canvas:"#canvas3d",hud:"#hudAim",deck:".spectator-deck",scoreboard:".scoreboard-panel",alive:".alive-panel"};
 const out={};for(const [k,s] of Object.entries(sels)){const a=document.querySelector(s),r=a.getBoundingClientRect(),style=getComputedStyle(a);out[k]={x:r.x,y:r.y,w:r.width,h:r.height,shown:style.display!=="none"&&style.visibility!=="hidden"&&!!(r.width&&r.height)};}
 return {...out,viewport:[innerWidth,innerHeight],documentWidth:document.documentElement.scrollWidth,render:[Number(document.querySelector("#view3d").dataset.renderWidth),Number(document.querySelector("#view3d").dataset.renderHeight)],hudPixels:[document.querySelector("#hudAim").width,document.querySelector("#hudAim").height],dpr:devicePixelRatio,players:[document.querySelectorAll("#rosterCT .player").length,document.querySelectorAll("#rosterT .player").length],kills:document.querySelectorAll("#feed .kill").length};
});
const collision=(a,b)=>a.shown&&b.shown&&Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>1&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>1;
const out=[];
const near=(a,b,tolerance=1)=>Math.abs(a-b)<=tolerance;
function check(name,b,portrait,mobile,full=false,idle=false){
  assert(b.documentWidth<=b.viewport[0]+1,name+" horizontal overflow");
  assert(b.field.w>0&&b.field.h>0&&near(b.canvas.w,b.field.w)&&near(b.canvas.h,b.field.h),name+" field and canvas dimensions");
  assert(near(b.hud.w,b.canvas.w)&&near(b.hud.h,b.canvas.h),name+" HUD aligns with scene");
  assert(Math.abs(b.render[0]/b.render[1]-b.field.w/b.field.h)<.015,name+" 3D buffer aspect");
  assert(Math.abs(b.hudPixels[0]/b.hudPixels[1]-b.field.w/b.field.h)<.015,name+" HUD buffer aspect");
  if(mobile){
    assert(b.hudPixels[0]>=b.render[0]&&b.hudPixels[0]<=b.field.w*2+2,name+" density-aware overlay");
    assert(b.players[0]===5&&b.players[1]===5&&b.kills===4,name+" actual replay data");
    for(const [a,c] of [["radar","ct"],["feed","t"],["follow","ct"],["follow","t"],["director","scoreline"],["director","radar"],["director","feed"],["scoreline","feed"],["controls","ct"],["controls","t"],["controls","follow"]])assert(!collision(b[a],b[c]),name+" overlap "+a+" / "+c);
    if(portrait){
      assert(Math.abs(b.field.w/b.field.h-16/9)<.01,name+" widescreen portrait");
      assert(b.deck.shown&&b.follow.y>=b.field.y+b.field.h-1&&b.ct.y>=b.follow.y+b.follow.h-1,name+" detached player panels");
      if(full&&idle)assert(b.follow.y-b.field.y-b.field.h<=8,name+" no empty transport gap");
    }else{
      assert(!collision(b.radar,b.feed),name+" separated HUD corners");
      if(full)assert(near(b.field.w,b.viewport[0])&&near(b.field.h,b.viewport[1]),name+" fullscreen scene dimensions");
      else assert(b.viewer.h<=b.viewport[1]+20,name+" landscape viewer fits the phone height");
    }
  }
}
try{
 for(const [width,height,dpr,fallback] of [[390,844,3,true],[844,390,3,false],[320,700,2,true],[844,390,2,true],[1440,900,1,false]]){
  const mobile=width<1000,label=width+"x"+height+"-"+dpr+(fallback?"-fallback":"-native");
  if(process.env.MOBILE_CASE&&!(new RegExp(process.env.MOBILE_CASE)).test(label))continue;
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,hasTouch:mobile,isMobile:mobile});
  page.on("pageerror",e=>errors.push(String(e.message)));
  page.on("console",e=>{if(e.type()==="error"&&!e.text().includes("404"))console.log("console",label,e.text())});
  if(fallback)await page.addInitScript(()=>{Element.prototype.requestFullscreen=undefined;});
  await page.route(root+"**",async route=>{
    const f=route.request().url().slice(root.length);let b;
    if(f==="manifest.json")b=await fs.readFile(process.env.REPLAY_CATALOG);else if(!f.includes("..")&&!f.startsWith("sound/"))try{b=await fs.readFile(process.env.REPLAY_ASSETS+"/"+f)}catch{}
    return route.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:f==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});
  });
  const demo=await fs.readFile(process.env.REPLAY_DEM);
  await page.route(example.demo.url,r=>r.fulfill({body:demo,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}));
  await page.goto(new URL("?example=navi-fx-dust2&t=445.272371&slot=6&paused=1",url).href);
  await page.waitForFunction(()=>Number(document.querySelector("#view3d").dataset.renderedModels)>1,{}, {timeout:100000});
  await page.waitForFunction(()=>document.querySelectorAll("#rosterCT .player").length===5&&document.querySelectorAll("#rosterT .player").length===5);
  await page.waitForTimeout(700);
  assert(await page.locator("#observedPlayer").isVisible());
  assert.equal(await page.locator("#radarSize").inputValue(),"auto");
  assert.equal(await page.locator("#radarBox").isVisible(),!mobile);
  assert.equal(await page.locator(".radarCaption,.bomb-marker").count(),0);
  await page.locator("#xrayToggle").click();
  await page.waitForFunction(()=>Number(document.querySelector("#hudAim").dataset.xrayActors)>=0);
  // This real example has recorded director events, though the shared link
  // intentionally starts with an explicitly chosen player.
  if(await page.locator("#directorAuto").isVisible())await page.locator("#directorAuto").click();
  await page.waitForTimeout(600);
  if(mobile)await page.locator("#viewer").scrollIntoViewIfNeeded();
  const normal=await boxes(page);out.push({label,mode:"normal",...normal});
  console.log(label,"normal",JSON.stringify(normal));check(label+" normal",normal,width<height,mobile);
  await page.locator("#viewer").screenshot({path:"/tmp/mobile-"+label+"-normal.png"});
  await page.locator("#fullscreen").click();
  await page.waitForFunction(f=>f?document.querySelector("#viewer").classList.contains("immersive"):document.fullscreenElement?.id==="viewer",fallback);
  await page.waitForTimeout(700);
  const awake=await boxes(page);out.push({label,mode:"fullscreen",...awake});
  console.log(label,"fullscreen",JSON.stringify(awake));check(label+" fullscreen",awake,width<height,mobile,true);
  await page.waitForTimeout(500);
  await page.screenshot({path:"/tmp/mobile-"+label+"-fullscreen.png"});
  if(mobile){
    await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="true",{}, {timeout:10000});
    await page.waitForTimeout(300);
    const idle=await boxes(page);out.push({label,mode:"idle",...idle});
    console.log(label,"idle",JSON.stringify(idle));check(label+" idle",idle,width<height,mobile,true,true);
    assert.deepEqual(idle.field,awake.field,"fullscreen canvas geometry does not change on idle");
    assert.deepEqual(idle.render,awake.render);
    await page.screenshot({path:"/tmp/mobile-"+label+"-idle.png"});
    await page.touchscreen.tap(Math.round(awake.field.x+awake.field.w*.5),Math.round(awake.field.y+awake.field.h*.5));
    await page.waitForFunction(()=>document.querySelector("#viewer").dataset.controlsIdle==="false");
    await page.waitForTimeout(250);
  }
  if(mobile){
    await page.locator("#observerSettings summary").click();
    assert(await page.locator("#radarSize").isVisible());
    await page.locator("#radarSize").selectOption("large");
    await page.locator("#observerSettings summary").click();
    if(width>height){
      await page.locator("#mobileMore").click();
      await page.waitForTimeout(350);
      const expanded=await boxes(page);out.push({label,mode:"expanded",...expanded});
      console.log(label,"expanded",JSON.stringify(expanded));check(label+" expanded",expanded,false,true,true);
      await page.screenshot({path:"/tmp/mobile-"+label+"-expanded.png"});
      await page.locator("#mobileMore").click();
    }
  }
  await page.locator("#scoreboardToggle").click();
  assert(await page.locator("#scoreboard").isVisible());
  await page.locator("#scoreboardClose").click();
  await page.locator("#fullscreen").click();
  await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector("#viewer").classList.contains("immersive"));
  if(width===390&&fallback){
    await page.setViewportSize({width:844,height:390});
    await page.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.renderWidth)/1.5-document.querySelector("#canvas3d").clientWidth)<2);
    await page.locator("#viewer").scrollIntoViewIfNeeded();
    const rotated=await boxes(page);out.push({label,mode:"rotated",...rotated});
    check(label+" rotate",rotated,false,true);
    await page.screenshot({path:"/tmp/mobile-"+label+"-rotated.png"});
  }
  await page.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
await fs.writeFile("/tmp/mobile-layout-results.json",JSON.stringify(out,null,2));
