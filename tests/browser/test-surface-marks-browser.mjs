// Recorded game event projections on the matching approved map, with a
// controlled camera used solely for framebuffer comparison.
import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;assert(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decoder=new Replay(await fs.readFile(REPLAY_DEM));while(!decoder.step(256)){}
const summary=JSON.parse(decoder.prepare_surface_marks(await fs.readFile(REPLAY_BSP)));assert(summary.available&&summary.count>0);
const local=process.env.REPLAY_LOCAL_MARK==="1",runtime=process.env.REPLAY_RELEASE?"./releases/"+process.env.REPLAY_RELEASE+"/view3d.js":"../../src/browser/render/view3d.js";
const frame=JSON.parse(decoder.frame(local?757:120));assert(frame.estimatedDecals.length>0);
const backend=process.env.BACKEND||"webgpu";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
try{
  const page=await browser.newPage({viewport:{width:830,height:530}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async route=>{
    const name=route.request().url().slice(root.length);
    const file=name==="manifest.json"?REPLAY_CATALOG:name==="maps/de_dust2.bsp"?REPLAY_BSP:name==="maps/de_dust2.wad"?REPLAY_WAD:name==="wads/decals.wad"?REPLAY_ASSETS+"/"+name:null;
    return route.fulfill(file?{body:await fs.readFile(file),headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await page.goto(process.env.REPLAY_URL||"http://127.0.0.1:8768/");
  await page.evaluate(async({root,backend,local,runtime})=>{
    document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
    const api=await import(runtime),manifest=await fetch(root+"manifest.json").then(r=>r.json());
    const bsp=await fetch(root+"maps/de_dust2.bsp").then(r=>r.arrayBuffer()),wad=local?null:await fetch(root+"maps/de_dust2.wad").then(r=>r.arrayBuffer());
    const view=await api.createView(document.querySelector("#testCanvas"),local?"kz_ea_highblock":"de_dust2",bsp,wad,null,manifest,backend,"main");
    await view.loadModels([],[],()=>true);
    window.testMark=async({mark,frame,yaw,enabled,match=true})=>{
      const a=yaw*Math.PI/180,org=mark.origin,d=48,cam=[org[0]-Math.cos(a)*d,org[1]-Math.sin(a)*d,org[2]+4],pitch=Math.atan2(4,d)*180/Math.PI;
      const p={slot:1,origin:cam,angles:[pitch,yaw,0],solid:2,health:100,fov:90};
      const snapshot={time:frame.time,players:[p],pov:p,lighting:frame.lighting,entities:[],effects:[],decals:[],estimatedDecals:[mark],replayEstimatedDecals:enabled,matchMapCrc:match,replayBob:false};
      return view.render(snapshot,1,false);
    };
  },{root,backend,local,runtime});
  let found=false;
  for(const mark of frame.estimatedDecals.slice(0,6)){
    for(const yaw of [0,45,90,135,180,225,270,315]){
      const args={mark,frame,yaw};
      const off=await page.evaluate(a=>window.testMark({...a,enabled:false}),args);
      assert.equal(off.camera.estimatedDecalPolygons,0);
      const before=await page.locator("#testCanvas").screenshot();
      const on=await page.evaluate(a=>window.testMark({...a,enabled:true}),args);
      if(!on.camera.estimatedDecalPolygons)continue;
      const after=await page.locator("#testCanvas").screenshot();
      if(before.equals(after))continue;
      const bad=await page.evaluate(a=>window.testMark({...a,enabled:true,match:false}),args);
      assert.equal(bad.camera.estimatedDecalPolygons,0);
      assert.deepEqual(await page.locator("#testCanvas").screenshot(),before);
      await page.evaluate(a=>window.testMark({...a,enabled:true}),args);
      assert.deepEqual(await page.locator("#testCanvas").screenshot(),after);
      await fs.writeFile("/tmp/replay-estimated-mark-"+backend+".png",after);
      console.log("PASS visible estimated mark",backend,mark.name,"polygons",on.camera.estimatedDecalPolygons,"yaw",yaw);
      found=true;break;
    }
    if(found)break;
  }
  assert(found,"No visible estimated mark");
  assert.deepEqual(errors,[]);
}finally{await browser.close();decoder.free();}
