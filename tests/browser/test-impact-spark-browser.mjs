import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const file=process.env.IMPACT_FIXTURE??"/tmp/impact-train-fixture.json",fixture=JSON.parse(await fs.readFile(file,"utf8"));
const mark=fixture.mark;assert.equal(mark.kind,"estimatedMetalImpact");assert(mark.estimated&&mark.surfaceMaterial==="estimatedMetalTextureName");
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:(process.env.CHROMIUM_FLAGS||"").split(" ").filter(Boolean)});
try{
 const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];
 page.on("pageerror",e=>errors.push(String(e.message)));
 await page.route(root+"**",async route=>{
  const name=route.request().url().slice(root.length),dir=process.env.REPLAY_ASSETS??"/tmp/round-outcome-assets";
  const allowed=name==="manifest.json"||name==="maps/de_train.bsp"||name==="maps/de_train.wad";
  const bytes=allowed?await fs.readFile(dir+"/"+name).catch(()=>null):null;
  return route.fulfill(bytes?{body:bytes,headers:{"Access-Control-Allow-Origin":"*"},contentType:name==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});
 });
 await page.goto(process.env.REPLAY_URL??"http://127.0.0.1:8798/");
 const backend=process.env.BACKEND??"webgpu";
 await page.evaluate(async({root,backend})=>{
  document.body.innerHTML='<canvas id="impactCanvas" width="800" height="500" style="position:fixed;top:0;left:0;width:800px;height:500px"></canvas>';
  const api=await import("../../src/browser/render/view3d.js"),manifest=await fetch(root+"manifest.json").then(r=>r.json());
  const bsp=await fetch(root+"maps/de_train.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_train.wad").then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector("#impactCanvas"),"de_train",bsp,wad,null,manifest,backend,"main");
  await view.loadModels([],[],()=>true);
  window.drawImpact=async({mark,lighting,enabled=true,match=true,age=.08,distance=48})=>{
    const norm=mark.direction,org=mark.origin,cam=org.map((x,i)=>x+norm[i]*distance);
    // Axis aligned surface normal points toward empty space, camera looks
    // toward the exact same historical projection without inventing a hit.
    const delta=org.map((x,i)=>x-cam[i]),yaw=Math.atan2(delta[1],delta[0])*180/Math.PI,pitch=-Math.atan2(delta[2],Math.hypot(delta[0],delta[1]))*180/Math.PI;
    const p={slot:1,origin:cam,angles:[pitch,yaw,0],solid:2,health:100,fov:90};
    return view.render({time:mark.time+age,players:[p],pov:p,lighting,entities:[],effects:[mark],decals:[],estimatedDecals:[],
      matchMapCrc:match,replayEstimatedDecals:enabled,replayBob:false},1,false);
  };
 },{root,backend});
 const args={mark,lighting:fixture.frame.lighting};
 const off=await page.evaluate(a=>window.drawImpact({...a,enabled:false}),args);
 assert.equal(off.camera.effectStreakVertices,0);
 const before=await page.locator("#impactCanvas").screenshot();
 const on=await page.evaluate(a=>window.drawImpact(a),args);
 assert(on.camera.effectStreakVertices>0);
 const after=await page.locator("#impactCanvas").screenshot();
 assert(!before.equals(after),"sparks must change actual framebuffer");
 const wrong=await page.evaluate(a=>window.drawImpact({...a,match:false}),args);
 assert.equal(wrong.camera.effectStreakVertices,0);
 assert.deepEqual(await page.locator("#impactCanvas").screenshot(),before);
 const future=await page.evaluate(a=>window.drawImpact({...a,age:-.01}),args);assert.equal(future.camera.effectStreakVertices,0);
 const expired=await page.evaluate(a=>window.drawImpact({...a,age:.51}),args);assert.equal(expired.camera.effectStreakVertices,0);
 const repeat=await page.evaluate(a=>window.drawImpact(a),args);assert.equal(repeat.camera.effectStreakVertices,on.camera.effectStreakVertices);
 assert.deepEqual(await page.locator("#impactCanvas").screenshot(),after);
 await fs.writeFile("/tmp/impact-spark-"+backend+"-off.png",before);await fs.writeFile("/tmp/impact-spark-"+backend+"-on.png",after);
 assert.deepEqual(errors,[]);
 console.log("PASS actual Train validated surface:",backend,JSON.stringify({mark,vertices:on.camera.effectStreakVertices,seekStable:true,wrongMapExcluded:true}));
}finally{await browser.close();}
