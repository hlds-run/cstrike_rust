import assert from "node:assert/strict";
import {chromium} from "playwright";
import {PNG} from "pngjs";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-webgpu"]});
try{
 for(const [width,height,dpr] of [[1440,900,1],[390,844,3],[844,390,3]]){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,hasTouch:dpr>1});
  await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
  await page.goto(process.env.REPLAY_URL);
  const settings=page.locator("#observerSettings summary");await settings.waitFor();
  const geometry=await settings.locator("svg path").evaluate(p=>({length:p.getTotalLength(),x:p.getBBox().x,y:p.getBBox().y,w:p.getBBox().width,h:p.getBBox().height,arcs:(p.getAttribute("d").match(/A/g)||[]).length,transform:p.getAttribute("transform")}));
  assert.equal(geometry.arcs,8);assert.equal(geometry.transform,null);assert(Math.abs(geometry.x+geometry.w/2-12)<.02);assert(Math.abs(geometry.y+geometry.h/2-12)<.02);assert(Math.abs(geometry.w-geometry.h)<.02);
  await settings.click();assert(await page.locator("#observerSettings").evaluate(e=>e.open));await settings.click();
  if(dpr===1)await settings.screenshot({path:"/tmp/new-settings-icon.png",scale:"css"});
  // Use the real three overlay nodes and the real aim/X-ray drawing functions.
  // Synthetic overlapping content deliberately creates the otherwise rare
  // same-pixel collision among name, message, and reticle.
  const result=await page.evaluate(async()=>{
    const {drawClassicAim}=await import("../../src/browser/hud/replay-hud.js");
    const {drawXray}=await import("../../src/browser/render/replay-overlays.js");
    const field=document.querySelector(".field"),world=document.querySelector("#view3d"),
      aim=document.querySelector("#hudAim"),underlay=document.querySelector("#hudUnderlay"),
      text=document.querySelector("#recordedHudText"),chat=document.querySelector("#recordedChat");
    const viewer=document.querySelector("#viewer");
    viewer.style.cssText="position:fixed;inset:0;display:block;width:100%;height:100%;max-width:none;z-index:9999;background:#123;";
    field.style.cssText="position:absolute;inset:0;height:100%;min-height:0;width:100%;";
    const stage=field.parentElement;stage.style.cssText="position:absolute;inset:0;display:block;";
    for(const node of [...viewer.children])if(node!==stage)node.style.display="none";
    for(const node of [...stage.children])if(node!==field)node.style.display="none";
    for(const node of [...field.children])if(![world,text,chat].includes(node))node.style.display="none";
    for(const node of [...world.children])if(![aim,underlay].includes(node))node.style.display="none";
    world.hidden=false;text.hidden=false;chat.hidden=false;
    const w=field.clientWidth,h=field.clientHeight,scale=devicePixelRatio,css={width:w,height:h},size={width:w*scale,height:h*scale};
    const labels={xrayModels:[7],actors:[{slot:7,min:[.45,.53],max:[.55,.65]}]},players=[{slot:7,hotkey:"7",name:"JUGGERNAUT",team:"TERRORIST"}];
    const player={slot:1,solid:3,health:100,fov:20,weapon:"models/p_awp.mdl",velocity:[0,0,0]};
    drawClassicAim(aim,player,size,0,[],false,"vector",null,false,safe=>{
      const c=underlay.getContext("2d");c.fillStyle="#0022ff";c.fillRect(0,0,size.width,size.height);
      drawXray(underlay,labels,players,true,safe,true);
    },underlay);
    text.style.cssText="position:absolute;inset:0;pointer-events:none;";
    const line=document.createElement("div");line.className="recorded-hud-line";line.textContent="Timeout (T): 0:16 (1 / 4)";line.style.cssText="position:absolute;left:25%;right:25%;top:40%;bottom:40%;background:#ffff00;max-width:none;display:grid;place-items:start center;";text.append(line);
    chat.style.cssText="position:absolute;left:25%;top:68%;width:50%;height:10%;max-height:none;background:#00ffff;";chat.textContent="Recorded chat";
    const z=[underlay,text,chat,aim].map(e=>Number(getComputedStyle(e).zIndex));
    const labelPixels=underlay.dataset.xrayActors;
    const source=aim.getContext("2d").getImageData(Math.floor(size.width/2),Math.floor(size.height/2),1,1).data;
    return {z,labelPixels,source:[...source],css};
  });
  assert.equal(result.labelPixels,"1");assert(result.z[0]<result.z[1]&&result.z[0]<result.z[2]&&result.z[1]<result.z[3]&&result.z[2]<result.z[3]);
  const screenshot=await page.locator(".field").screenshot({path:`/tmp/overlay-order-${width}.png`});
  const im=PNG.sync.read(screenshot);const pixel=(x,y)=>[...im.data.subarray(4*(Math.floor(im.height*y)*im.width+Math.floor(im.width*x)),4*(Math.floor(im.height*y)*im.width+Math.floor(im.width*x))+3)];
  const center=pixel(.5,.5),message=pixel(.36,.52),chat=pixel(.36,.74),background=pixel(.2,.8);
  assert(center[0]>100&&center[1]<100&&center[2]<100,JSON.stringify(center));
  assert.deepEqual(message,[255,255,0]);assert.deepEqual(chat,[0,255,255]);assert.deepEqual(background,[0,34,255]);
  console.log("PASS",width,height,dpr,geometry,result.z,{center,message,chat,background});await page.close();
 }
}finally{await browser.close();}
