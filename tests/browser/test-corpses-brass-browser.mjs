// Actual recorded ClCorpse and Brass messages; a controlled camera verifies
// real asset rendering without claiming original spectator perspective.
import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;assert(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decoder=new Replay(await fs.readFile(REPLAY_DEM));while(!decoder.step(256)){}
const records=JSON.parse(decoder.effect_events()),corpse=records.filter(e=>e.kind==="corpse"),brass=records.filter(e=>e.kind==="recordedBrass"),direct=brass.filter(e=>e.assetAvailable);
assert(corpse.length&&direct.length);
const counts=JSON.parse(decoder.protocol_inventory());
assert.equal(corpse.length,counts.find(r=>r.name==="ClCorpse").count);
assert.equal(brass.length,counts.find(r=>r.name==="Brass").count);
assert(!records.filter(e=>e.kind==="shell").some(e=>direct.some(b=>b.slot===e.slot&&b.model===e.model&&Math.abs(b.time-e.time)<.1)));
const reset=records.find(e=>e.kind==="decalReset"&&e.time>corpse[0].time);
assert(reset);
assert(JSON.parse(decoder.frame(corpse[0].time+.1)).corpses.some(e=>e.time===corpse[0].time));
assert(!JSON.parse(decoder.frame(reset.time+.01)).corpses.some(e=>e.time===corpse[0].time));
const groups=[{kind:"corpse",event:corpse[0]},{kind:"recordedBrass",event:direct[0]}].map(g=>({...g,frame:JSON.parse(decoder.frame(g.event.time+.08))}));
const assets=JSON.parse(decoder.effect_assets());
const backend=process.env.BACKEND||"webgpu";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
try{
  const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async route=>{
    const name=route.request().url().slice(root.length);
    const file=name==="manifest.json"?REPLAY_CATALOG:name==="maps/de_dust2.bsp"?REPLAY_BSP:name==="maps/de_dust2.wad"?REPLAY_WAD:
      /^(gfx\/env\/des[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[a-z0-9_]+\.mdl|sprites\/[a-z0-9_]+\.spr|wads\/decals\.wad)$/.test(name)?REPLAY_ASSETS+"/"+name:null;
    const body=file?await fs.readFile(file).catch(()=>null):null;
    return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await page.goto(process.env.REPLAY_URL||"http://127.0.0.1:8768/");
  await page.evaluate(async({root,backend,assets})=>{
    document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
    const api=await import("../../src/browser/render/view3d.js"),manifest=await fetch(root+"manifest.json").then(r=>r.json());
    const bsp=await fetch(root+"maps/de_dust2.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_dust2.wad").then(r=>r.arrayBuffer());
    const view=await api.createView(document.querySelector("#testCanvas"),"de_dust2",bsp,wad,null,manifest,backend,"main");
    await view.loadModels([],[],()=>true,assets);
    window.testCorpseBrass=async({event,frame,yaw,enabled,age=.08})=>{
      const a=yaw*Math.PI/180,org=event.origin,d=event.kind==="corpse"?96:36,lift=event.kind==="corpse"?32:8,cam=[org[0]-Math.cos(a)*d,org[1]-Math.sin(a)*d,org[2]+lift],pitch=Math.atan2(lift,d)*180/Math.PI;
      const p={slot:1,origin:cam,angles:[pitch,yaw,0],solid:2,health:100,fov:90};
      const snapshot={time:event.time+age,players:[p],pov:p,lighting:frame.lighting,entities:[],effects:enabled&&event.kind==="recordedBrass"?[event]:[],corpses:enabled&&event.kind==="corpse"?[event]:[],decals:[],matchMapCrc:true,replayBob:false};
      return view.render(snapshot,1,false);
    };
  },{root,backend,assets});
  const result=(r,kind)=>kind==="corpse"?r.camera.recordedCorpses:r.camera.recordedTentEffects.recordedBrass;
  for(const item of groups){
    let matched=false;
    for(const yaw of [0,45,90,135,180,225,270,315]){
      const args={...item,yaw};
      const offResult=await page.evaluate(a=>window.testCorpseBrass({...a,enabled:false}),args);
      assert.equal(item.kind==="corpse"?result(offResult,item.kind).length:result(offResult,item.kind),0);
      const before=await page.locator("#testCanvas").screenshot();
      const onResult=await page.evaluate(a=>window.testCorpseBrass({...a,enabled:true}),args),row=result(onResult,item.kind);
      if(item.kind==="corpse"){
        assert.equal(row.length,1);assert.deepEqual(row[0].origin,item.event.origin);assert.equal(row[0].sequence,item.event.sequence);
      }else assert(row>0);
      const after=await page.locator("#testCanvas").screenshot();
      if(before.equals(after))continue;
      await page.evaluate(a=>window.testCorpseBrass({...a,enabled:false}),args);
      const repeat=await page.evaluate(a=>window.testCorpseBrass({...a,enabled:true}),args);
      assert.deepEqual(result(repeat,item.kind),row);
      assert.deepEqual(await page.locator("#testCanvas").screenshot(),after);
      await fs.writeFile("/tmp/replay-"+item.kind+"-"+backend+".png",after);
      console.log("Recorded",item.kind,backend,"visible deterministic frame; source",item.event.source);
      matched=true;break;
    }
    assert(matched,item.kind+" did not affect visible framebuffer");
  }
  assert.deepEqual(errors,[]);
  console.log("PASS actual corpse and brass messages",backend,{corpse:corpse.length,brass:brass.length,renderable:direct.length});
}finally{await browser.close();decoder.free();}
