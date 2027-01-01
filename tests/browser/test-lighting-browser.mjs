// Fixed-camera comparison on actual approved map assets and real replay poses.
// The test checks native gamma/brightness, not a CSS overlay.
import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;
assert(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decoder=new Replay(await fs.readFile(REPLAY_DEM));while(!decoder.step(256)){}
const poses=[{time:1500,slot:5},{time:113,slot:5},{time:114.8,slot:6},{time:127,slot:9}].map(p=>({...p,frame:JSON.parse(decoder.frame(p.time))})).filter(p=>p.frame.players?.some(v=>v.slot===p.slot));
assert(poses.length>=3);
const backend=process.env.BACKEND||"webgpu",root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const choices=[[2.2,1,0,0],[2.7,1.5,48,.75]];
try{
 const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route(root+"**",async route=>{
  const name=route.request().url().slice(root.length);
  const file=name==="manifest.json"?REPLAY_CATALOG:name==="maps/de_dust2.bsp"?REPLAY_BSP:name==="maps/de_dust2.wad"?REPLAY_WAD:["maps/de_train.bsp","maps/de_train.wad"].includes(name)?REPLAY_ASSETS+"/"+name:
   /^(gfx\/env\/[a-z0-9_]+\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[a-z0-9_]+\.mdl|sprites\/[a-z0-9_]+\.spr|wads\/decals\.wad)$/.test(name)?REPLAY_ASSETS+"/"+name:null;
  const body=file?await fs.readFile(file).catch(()=>null):null;
  return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
 });
 await page.goto(process.env.REPLAY_URL||"http://127.0.0.1:8778/");
 await page.evaluate(async({root,backend,poses,assets})=>{
  document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
  const api=await import("../../src/browser/render/view3d.js"), manifest=await fetch(root+"manifest.json").then(r=>r.json());
  const bsp=await fetch(root+"maps/de_dust2.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_dust2.wad").then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector("#testCanvas"),"de_dust2",bsp,wad,null,manifest,backend,"main");
  await view.loadModels(poses.flatMap(p=>p.frame.players),poses.flatMap(p=>p.frame.entities||[]),()=>true,assets);
  window.drawLighting=async({pose,settings})=>{view.gamma(settings[0],settings[1]);view.visibility(settings[2]);view.shadowLift(settings[3]);return view.render({...pose.frame,matchMapCrc:true,replayBob:false},pose.slot,false);};
  window.installTrain=async()=>{
    view.free();
    const bsp=await fetch(root+"maps/de_train.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_train.wad").then(r=>r.arrayBuffer());
    const train=await api.createView(document.querySelector("#testCanvas"),"de_train",bsp,wad,null,manifest,backend,"main");
    window.drawLighting=async({pose,settings})=>{train.gamma(settings[0],settings[1]);train.visibility(settings[2]);train.shadowLift(settings[3]);return train.render(pose.frame,pose.slot,false);};
  };
 },{root,backend,poses,assets:JSON.parse(decoder.effect_assets())});
 const results=[];
 const trainPoses=[0,90,180,270].map(yaw=>({time:"train-"+yaw,slot:1,frame:{time:10,players:[{slot:1,origin:[-1676,1464,-184],angles:[0,yaw,0],solid:2,health:100,fov:90}],entities:[],matchMapCrc:true,replayBob:false}}));
 for(const pose of [...poses,...trainPoses]){
  if(pose.time==="train-0")await page.evaluate(()=>window.installTrain());
  const frames=[];
  for(const settings of choices){
   const info=await page.evaluate(a=>window.drawLighting(a),{pose,settings});
   if(typeof pose.time==="number")assert(info.count>0);
   const screenshot=await page.locator("#testCanvas").screenshot();
   const metrics=await page.evaluate(async b64=>{
    const i=new Image();i.src="data:image/png;base64,"+b64;await i.decode();const c=new OffscreenCanvas(i.width,i.height),ctx=c.getContext("2d");ctx.drawImage(i,0,0);
    const p=ctx.getImageData(0,0,i.width,i.height).data;
    let sum=0,dark=0,clipped=0,tot=0;for(let j=0;j<p.length;j+=4){const y=.2126*p[j]+.7152*p[j+1]+.0722*p[j+2];sum+=y;dark+=y<35;clipped+=Math.min(p[j],p[j+1],p[j+2])>=248;tot++;}
    return {mean:sum/tot,dark:dark/tot,clipped:clipped/tot};
   },screenshot.toString("base64"));
   const path="/tmp/replay-light-"+backend+"-"+pose.time+"-"+settings.join("_")+".png";
   await fs.writeFile(path,screenshot);
   frames.push({settings,...metrics});console.log(pose.time,settings,metrics);
  }
  assert(frames[1].mean>=frames[0].mean,"brighter defaults must not lower mean");
  assert(frames[1].clipped-frames[0].clipped<0.015,"no broad highlight clipping");
  if(typeof pose.time==="number")assert(frames[1].mean>frames[0].mean*1.1);
  results.push({pose:pose.time,frames});
 }
 assert(results.filter(r=>typeof r.pose==="string").some(r=>r.frames[1].mean>r.frames[0].mean+5),"real Train must visibly brighten");
 assert.deepEqual(errors,[]);
 await fs.writeFile("/tmp/replay-light-metrics-"+backend+".json",JSON.stringify(results,null,2));
}finally{await browser.close();decoder.free();}
