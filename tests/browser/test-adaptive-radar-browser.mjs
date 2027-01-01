import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(String(e.message)));
 const catalog=await fs.readFile("/tmp/radio-assets/manifest.json");
 await page.route("**/stock-assets/v1/**",async r=>{const f=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];let b;if(f==="manifest.json")b=catalog;else if(!f.includes("..")&&!f.startsWith("sound/"))try{b=await fs.readFile("/tmp/radio-assets/"+f)}catch{}return r.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:f==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});});
 await page.goto(process.env.REPLAY_URL??"http://127.0.0.1:8797/");
 await page.evaluate(async()=>{window.radarTrace=[];const {ReplayRadar}=await import("../../src/browser/radar/replay-radar.js"),draw=ReplayRadar.prototype.draw;
 ReplayRadar.prototype.draw=function(canvas,players,selected,compact,camera,effects,entities,time){draw.call(this,canvas,players,selected,compact,camera,effects,entities,time);if(compact&&this.focus&&this.bounds){
 const f=this.focus,proj=this.projection(f.w,f.h,players,true),pts=players.filter(p=>p.origin?.slice(0,2).every(Number.isFinite)&&!(p.flags&1)&&!(Number.isFinite(p.health)&&p.health<=0)&&p.solid!==0).map(p=>p.origin);
 const bomb=effects.findLast(e=>e.kind==="bomb"&&e.planted);if(bomb)pts.push(bomb.origin);
 const outside=pts.map(proj).filter(([x,y])=>Math.abs((x-f.x)*f.zoom)>f.w/2-10||Math.abs((y-f.y)*f.zoom)>f.h/2-10).length;
 radarTrace.push({time,zoom:f.zoom,actors:pts.length,outside,bomb:!!bomb,rasters:this.rasters});}};});
 await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM??"/tmp/dust-radio.dem");
 await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
 const seek=async t=>{await page.locator("#seek").evaluate((e,t)=>{e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},t);await page.waitForTimeout(500);};
 await seek(Number(process.env.START??100));
 await page.locator("#view3").click();
 await page.waitForFunction(()=>radarTrace.length>0,{}, {timeout:90000});
 await page.locator("#soundToggle").evaluate(e=>{if(e.getAttribute("aria-pressed")==="true")e.click()});
 for(const t of (process.env.TIMES??"100,125,150,175,200,225,250,275,300,325,350,375,400,425,450,475,500,525,550,575,600,625,650").split(",").map(Number)){await seek(t);await page.waitForTimeout(50);}
 const data=await page.evaluate(()=>radarTrace);
 assert(data.length>=5);assert(data.every(x=>x.outside===0));assert(Math.max(...data.map(x=>x.zoom))>1.8);
 assert.equal(await page.locator("#canvas").getAttribute("data-focus-zoom"),null);
 const clustered=data.reduce((a,b)=>a.zoom>b.zoom?a:b);await seek(clustered.time);
 await page.locator("#radarCanvas").screenshot({path:"/tmp/radar-focus-cluster.png"});
 const prev=await page.evaluate(()=>radarTrace.at(-1));await page.locator("#play").click();await page.waitForTimeout(1600);await page.locator("#play").click();await page.waitForTimeout(500);
 const after=await page.evaluate(()=>radarTrace.at(-1));assert.equal(after.rasters,prev.rasters);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({samples:data.length,minZoom:Math.min(...data.map(x=>x.zoom)),maxZoom:Math.max(...data.map(x=>x.zoom)),outside:data.reduce((a,b)=>a+b.outside,0),clustered,prev,after}));
}finally{await browser.close();}
