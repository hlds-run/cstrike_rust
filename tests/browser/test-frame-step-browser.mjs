import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
const catalog=await fs.readFile(process.env.REPLAY_CATALOG);
const page=await browser.newPage({viewport:{width:1280,height:800}});
const errors=[];page.on("pageerror",e=>errors.push(String(e.message)));
try{
 await page.addInitScript(()=>{
   window.trace={steps:[],renders:[],frames:[],maxOutstanding:0,outstanding:0,delay:0,decodeDelay:0};
   const post=Worker.prototype.postMessage;
   Worker.prototype.postMessage=function(m,...args){
     if(m.kind==="step"){trace.steps.push({time:m.time,dir:m.direction,at:performance.now()});trace.outstanding++;trace.maxOutstanding=Math.max(trace.maxOutstanding,trace.outstanding);}
     if(m.kind==="render"){this.renderer=true;trace.renders.push(performance.now());}
     return post.call(this,m,...args);
   };
   const h=Object.getOwnPropertyDescriptor(Worker.prototype,"onmessage");
   Object.defineProperty(Worker.prototype,"onmessage",{...h,set(fn){h.set.call(this,e=>{
     const done=()=>{if(e.data.stepEpoch!==undefined){trace.outstanding--;trace.frames.push({time:e.data.stepTime,at:performance.now(),dir:e.data.stepDirection});}fn.call(this,e);};
     if(e.data.stepEpoch!==undefined&&trace.decodeDelay)setTimeout(done,trace.decodeDelay);else if(this.renderer&&e.data?.result?.camera&&trace.delay)setTimeout(done,trace.delay);else done();
   });}});
 });
 await page.route("**/stock-assets/v1/**",async r=>{
   const f=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];let b;
   if(f==="manifest.json")b=catalog;else if(!f.includes("..")&&!f.startsWith("sound/"))try{b=await fs.readFile(process.env.REPLAY_ASSETS+"/"+f)}catch{}
   return r.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:f==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});
 });
 await page.goto(process.env.REPLAY_URL);
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
 const w=async()=>page.waitForFunction(()=>trace.outstanding===0);
 const state=()=>page.evaluate(()=>({n:trace.steps.length,frames:[...trace.frames],max:trace.maxOutstanding,t:Number(document.querySelector("#seek").value),render:Number(document.querySelector("#view3d").dataset.replayFrameTime),playing:document.querySelector("#play").getAttribute("aria-label")}));
 await page.locator("#seek").evaluate(e=>{e.value="100";e.dispatchEvent(new Event("input",{bubbles:true}));});
 await page.waitForTimeout(500);
 for(const mode of ["2D","3D"]){
   if(mode==="3D"){await page.locator("#view3").click();await page.waitForFunction(()=>Number(document.querySelector("#view3d").dataset.renderedModels)>2,{}, {timeout:60000});await page.waitForTimeout(1200);}
   const a=await state();
   await page.keyboard.press(".");await page.waitForTimeout(350);await w();const b=await state();
   assert.equal(b.n,a.n+1);assert(b.t>a.t);assert(Math.abs(b.t-b.frames.at(-1).time)<1e-8);
   await page.keyboard.press(".");await page.waitForTimeout(350);const c=await state();assert.equal(c.n,b.n+1);
   await page.keyboard.press(",");await page.waitForTimeout(350);const d=await state();assert.equal(d.n,c.n+1);assert(Math.abs(d.t-b.t)<1e-8,"reverse one exact stored frame");
   const russianStart=await state();
   await page.evaluate(()=>{
     document.dispatchEvent(new KeyboardEvent("keydown",{key:"ю",code:"Period",bubbles:true}));
     document.dispatchEvent(new KeyboardEvent("keyup",{key:"ю",code:"Period",bubbles:true}));
   });
   await page.waitForTimeout(350);const russianNext=await state();
   assert.equal(russianNext.n,russianStart.n+1);assert(russianNext.t>russianStart.t);
   const stats=[];
   for(const [key,delay] of [[".",0],[",",mode==="3D"?100:0]]){
     await page.evaluate(v=>trace.delay=v,delay);
     const old=await state();await page.keyboard.down(key);
     // Simulate operating-system repeated keydown events. These must not queue.
     for(let i=0;i<20;i++){await page.keyboard.down(key);await page.waitForTimeout(28);}
     await page.waitForTimeout(650);await page.keyboard.up(key);
     await page.waitForTimeout(350);await w();const next=await state();
     assert(next.n-old.n>=4,"hold must advance repeatedly");
     const times=next.frames.slice(old.frames.length).map(x=>x.time);
     assert(times.every((t,i)=>!i||(key==="."?t>times[i-1]:t<times[i-1])));
     assert.equal(next.max,1,"only one step request outstanding");
     await page.waitForTimeout(300);assert.equal((await state()).n,next.n,"release stops hold");
     if(mode==="3D")assert(Math.abs(next.render-next.t)<0.00002,"last frame presented");
     stats.push({key,delay,steps:next.n-old.n,first:times[0],last:times.at(-1),maxOutstanding:next.max});
   }
   await page.evaluate(()=>{trace.delay=0;trace.decodeDelay=250});
   const beforeSeek=await state();
   await page.keyboard.down(".");
   await page.waitForFunction(n=>trace.steps.length>n,beforeSeek.n);
   await page.keyboard.up(".");
   await page.locator("#seek").evaluate(e=>{e.value="120";e.dispatchEvent(new Event("input",{bubbles:true}));});
   await page.waitForTimeout(800);
   assert(Math.abs((await state()).t-120)<1e-8,"manual seek supersedes pending step");
   if(mode==="3D")assert(Math.abs((await state()).render-120)<0.00002);
   await page.evaluate(()=>trace.decodeDelay=0);
   await page.locator("#soundToggle").evaluate(e=>{if(e.getAttribute("aria-pressed")==="true")e.click()});
   await page.locator("#play").click();await page.waitForTimeout(350);
   await page.keyboard.press(".");await page.waitForTimeout(500);const paused=await state();
   assert.equal(paused.playing,"Play");await page.waitForTimeout(250);assert.equal((await state()).t,paused.t);
   console.log(JSON.stringify({mode,tap:b.t,reverse:d.t,stats,paused:paused.t}));
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
