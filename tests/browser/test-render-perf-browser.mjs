import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_ASSETS}=process.env;
const root=process.env.REPLAY_URL??"http://127.0.0.1:8782/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const manifest=await fs.readFile(REPLAY_CATALOG);
const output=[];
try{
 for(const name of (process.env.PERF_CASES??"baseline,opt").split(",")){
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on("pageerror",e=>errors.push(String(e.message)));
  page.on("console",e=>{if(e.type()==="error"&&!e.text().includes("404"))console.log("console",name,e.text())});
  await page.addInitScript(()=>{
    const counts=window.replayPerf={raf:0,frame:0,render:0,rosterChanges:0,rosterDetails:0};
    window.replayPerfDelay=0;
    const originalRAF=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=cb=>originalRAF(t=>{counts.raf++;cb(t)});
    const post=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(m,...args){if(m.kind==="frame"||m.kind==="render")counts[m.kind]++;if(m.kind==="render")this.replayPerfRenderer=true;return post.call(this,m,...args)};
    // A separate overload case delays only render acknowledgments to emulate
    // a saturated rendering backend. It is not a native performance measurement.
    const handler=Object.getOwnPropertyDescriptor(Worker.prototype,"onmessage");
    if(handler?.set)Object.defineProperty(Worker.prototype,"onmessage",{...handler,set(fn){
      handler.set.call(this,e=>{
        if(this.replayPerfRenderer&&e.data?.result?.camera&&window.replayPerfDelay)
          setTimeout(()=>fn.call(this,e),window.replayPerfDelay);
        else fn.call(this,e);
      });
    }});
    const observe=()=>{
      const targets=[document.querySelector("#rosterCT"),document.querySelector("#rosterT")].filter(Boolean);
      const observer=new MutationObserver(records=>{
        for(const m of records){
          if(m.type==="childList"){counts.rosterChanges++;if(m.target.classList?.contains("detail"))counts.rosterDetails++}
        }
      });for(const target of targets)observer.observe(target,{subtree:true,childList:true});
    };
    document.addEventListener("DOMContentLoaded",observe,{once:true});
  });
  await page.route("**/stock-assets/v1/**",async r=>{
    const f=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];
    let b; if(f==="manifest.json")b=manifest;else if(!f.includes("..")&&!f.startsWith("sound/"))try{b=await fs.readFile(REPLAY_ASSETS+"/"+f)}catch{}
    return r.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:f==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});
  });
  await page.goto(root+name+"/");
  assert.equal(await page.locator("#fpsLimit").inputValue(),"0");
  await page.locator("#demo").setInputFiles(REPLAY_DEM);
  await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
  async function seek(t){await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},t)}
  await seek(100);
  await page.locator("#view3").click();
  await page.waitForFunction(()=>Number(document.querySelector("#view3d").dataset.renderedModels)>2,{}, {timeout:60000});
  await page.waitForTimeout(1200);
  const backend=await page.locator("#view3d").getAttribute("data-backend"),thread=await page.locator("#view3d").getAttribute("data-thread");
  assert.equal(thread,"worker");
  await page.locator("#soundToggle").evaluate(e=>{if(e.getAttribute("aria-pressed")==="true")e.click()});
  await page.locator(".player[data-slot='7']").click();
  await page.waitForTimeout(800);
  const img=await page.locator("#canvas3d").screenshot();
  const camera=await page.locator("#view3d").getAttribute("data-camera-pose");
  if(name==="baseline"){await fs.writeFile("/tmp/perf-baseline.png",img);await fs.writeFile("/tmp/perf-baseline-camera.json",camera);}
  else{
    assert.equal(camera,await fs.readFile("/tmp/perf-baseline-camera.json","utf8"),"exact paused camera/pose diagnostics");
    await fs.writeFile("/tmp/perf-opt.png",img);
    const images=[await fs.readFile("/tmp/perf-baseline.png"),img].map(b=>b.toString("base64"));
    const diff=await page.evaluate(async images=>{
      const pixels=async encoded=>{const image=new Image();image.src="data:image/png;base64,"+encoded;await image.decode();const canvas=new OffscreenCanvas(image.width,image.height),ctx=canvas.getContext("2d");ctx.drawImage(image,0,0);return ctx.getImageData(0,0,image.width,image.height).data};
      const [a,b]=await Promise.all(images.map(pixels));let changed=0,max=0;
      if(a.length!==b.length)throw Error("Frame size changed");
      for(let i=0;i<a.length;i+=4){const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));if(d)changed++;max=Math.max(max,d);}
      return {changed,max,pixels:a.length/4};
    },images);
    console.log("paused framebuffer comparison",JSON.stringify(diff));
    assert(diff.max<=3&&diff.changed<=diff.pixels*.01,"same paused 3D framebuffer, within software GPU rounding");
  }
  const cdp=await page.context().newCDPSession(page);await cdp.send("Performance.enable");
  const count=async()=>await page.evaluate(()=>({...replayPerf,time:Number(document.querySelector("#seek").value),renderTime:Number(document.querySelector("#view3d").dataset.replayFrameTime)}));
  const metrics=async()=>Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(x=>[x.name,x.value]));
  for(const {fps,delay} of [{fps:0,delay:0},{fps:30,delay:0},{fps:0,delay:100}]){
    await page.evaluate(delay=>{window.replayPerfDelay=delay},delay);
    await page.locator("#fpsLimit").evaluate((e,fps)=>{e.value=String(fps);e.dispatchEvent(new Event("change"))},fps);
    await seek(100);
    await page.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-100)<0.001);
    await page.waitForTimeout(700);
    const before=await count(),m0=await metrics();
    await page.locator("#play").click();
    await page.waitForTimeout(5000);
    await page.locator("#play").click();
    await page.waitForTimeout(600);
    const after=await count(),m1=await metrics();
    const d=Object.fromEntries(Object.keys(before).map(k=>[k,after[k]-before[k]]));
    const r={name,fps,delay,backend,thread,...d,taskMs:Math.round(1000*(m1.TaskDuration-m0.TaskDuration)),scriptMs:Math.round(1000*(m1.ScriptDuration-m0.ScriptDuration)),layoutMs:Math.round(1000*(m1.LayoutDuration-m0.LayoutDuration)),pausedGap:Math.abs(after.renderTime-after.time)};
    console.log(JSON.stringify(r));output.push(r);
    assert(r.time>=3.5&&r.time<=7.5,"playback must continue at real recorded clock rate");
    assert(r.pausedGap<0.002,"exact paused final snapshot");
    const idleBefore=await count(); await page.waitForTimeout(1200);const idleAfter=await count();
    const idle={name,fps,delay,idleRaf:idleAfter.raf-idleBefore.raf,idleFrame:idleAfter.frame-idleBefore.frame,idleRender:idleAfter.render-idleBefore.render};
    console.log(JSON.stringify(idle));output.push(idle);
    assert.equal(idle.idleFrame,0); assert.equal(idle.idleRender,0);
    if(name==="opt"){assert(idle.idleRaf<=1,"paused playback must not spin an animation clock");assert(r.frame<=r.render+3,"at most one queued visual sample, plus final exact seek");}
  }
  await page.evaluate(()=>{window.replayPerfDelay=0});
  await seek(161.7);
  await page.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-161.7)<0.002);
  await page.locator("#view2").click();
  await seek(100);
  await page.locator("#play").click();
  await page.waitForTimeout(500);
  await page.locator("#play").click();
  assert(Number(await page.locator("#seek").inputValue())>100.3,"2D playback remains responsive");
  await page.locator("#view3").click();
  await page.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-Number(document.querySelector("#seek").value))<0.002);
  assert.deepEqual(errors,[]);
  await page.close();
 }
}finally{await browser.close()}
await fs.writeFile("/tmp/perf-bench-results.json",JSON.stringify(output,null,2));
