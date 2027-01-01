import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--enable-unsafe-swiftshader","--use-angle=swiftshader"]});
try{
 for(const [map,dem,times,dpr] of [
  ["train","/tmp/train-radio.dem",[1291.7,1300,1316.5],3]
 ]){
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:dpr}),errors=[];page.on("pageerror",e=>errors.push(String(e.message)));
 const catalog=await fs.readFile("/tmp/radio-assets/manifest.json");
 await page.route("**/stock-assets/v1/**",async r=>{const f=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];let b;if(f==="manifest.json")b=catalog;else if(!f.includes("..")&&!f.startsWith("sound/"))try{b=await fs.readFile("/tmp/radio-assets/"+f)}catch{}return r.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:f==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});});
 // For visual comparison, serve PR57 replay-radar.js as replay-radar-base.js.
 await page.goto(process.env.REPLAY_URL??"http://127.0.0.1:8794/");
 await page.evaluate(async()=>{window.radarTrace=[];const {ReplayRadar}=await import("../../src/browser/radar/replay-radar.js"),{ReplayRadar:Old}=await import("./replay-radar-base.js"),draw=ReplayRadar.prototype.draw;
 ReplayRadar.prototype.draw=function(canvas,players,selected,compact,camera,effects,entities,time){const before=this.rasters,t0=performance.now();draw.call(this,canvas,players,selected,compact,camera,effects,entities,time);const elapsed=performance.now()-t0;
 if(compact&&this.focus&&this.bounds){
 const f=this.focus,proj=this.projection(f.w,f.h,players,true),pts=players.filter(p=>p.origin?.slice(0,2).every(Number.isFinite)&&!(p.flags&1)&&!(Number.isFinite(p.health)&&p.health<=0)&&p.solid!==0).map(p=>p.origin);
 const bomb=effects.findLast(e=>e.kind==="bomb"&&e.planted);if(bomb)pts.push(bomb.origin);
 const outside=pts.map(proj).filter(([x,y])=>Math.abs((x-f.x)*f.zoom)>f.w/2-10||Math.abs((y-f.y)*f.zoom)>f.h/2-10).length;
 radarTrace.push({time,zoom:f.zoom,actors:pts.length,outside,bomb:!!bomb,rasters:this.rasters,elapsed,built:this.rasters!==before});
 window.makeBefore=()=>{const old=new Old();old.setMap(this.polygons,this.sites,this.landmarks,this.playable);old.focus={...this.focus};const c=document.createElement("canvas");Object.defineProperties(c,{clientWidth:{value:canvas.clientWidth},clientHeight:{value:canvas.clientHeight}});const t=performance.now();old.draw(c,players,selected,compact,camera,effects,entities,time);const elapsed=performance.now()-t;return {data:c.toDataURL(),elapsed,zoom:old.focus.zoom};};}};});
 await page.locator("#demo").setInputFiles(dem);
 await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:180000});
 const seek=async t=>{await page.locator("#seek").evaluate((e,t)=>{e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},t);await page.waitForTimeout(500);};
 await seek(times[0]);
 await page.locator("#view3").click();
 // PR57 defaults auto radar; make explicit
 if(!await page.locator("#radarCanvas").isVisible()){await page.keyboard.press("m");}
 await page.waitForFunction(()=>radarTrace.length>0,{}, {timeout:90000});
 const canvas=page.locator("#radarCanvas");
 const capture=async(tag)=>{const b=await page.evaluate(()=>makeBefore());await fs.writeFile("/tmp/radar-close-"+map+"-"+tag+"-before.png",Buffer.from(b.data.split(",")[1],"base64"));await canvas.screenshot({path:"/tmp/radar-close-"+map+"-"+tag+"-after.png"});console.log("capture",map,tag,{beforeElapsed:b.elapsed,zoom:b.zoom});};
 await capture("full");
 for(const t of times){await seek(t);await capture(String(t));}
 const data=await page.evaluate(()=>radarTrace);
 assert(data.length>=3);assert(data.every(x=>x.outside===0));const clustered=data.reduce((a,b)=>a.zoom>b.zoom?a:b);await seek(clustered.time);await capture("zoom");
 assert(data.some(x=>x.bomb));assert.equal(await page.locator("#canvas").getAttribute("data-focus-zoom"),null);
 console.log(map,JSON.stringify({dpr,canvas:await canvas.evaluate(c=>[c.width,c.height,c.clientWidth,c.clientHeight]),samples:data.length,builds:data.filter(x=>x.built),maxZoom:clustered.zoom,clusterTime:clustered.time,outside:data.reduce((a,b)=>a+b.outside,0),meanCachedMs:data.filter(x=>!x.built).reduce((a,b)=>a+b.elapsed,0)/data.filter(x=>!x.built).length}));
 assert.deepEqual(errors,[]);await page.close();
 }
}finally{await browser.close();}
