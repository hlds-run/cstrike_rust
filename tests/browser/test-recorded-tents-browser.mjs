// Actual recorded temporary effects and approved local assets. A controlled
// replay camera is used solely to verify framebuffer output; it is not a
// reconstructed viewer perspective from the source recording.
import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;
assert(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decoder=new Replay(await fs.readFile(REPLAY_DEM));
while(!decoder.step(256)){}
const records=JSON.parse(decoder.effect_events());
const assets=JSON.parse(decoder.effect_assets());
assert(assets.some(e=>e.sprite==="sprites/blood.spr"));
assert(assets.some(e=>e.sprite==="sprites/bloodspray.spr"));
assert(assets.some(e=>e.model==="models/mil_crategibs.mdl"));
const groups=["bloodSprite","bloodStream","breakModel"].map(kind=>{
  const events=records.filter(e=>e.kind===kind);
  assert(events.length>0,kind);
  const event=events[0],time=event.time+0.15,frame=JSON.parse(decoder.frame(time));
  assert(frame.effects.some(e=>e.time===event.time&&e.kind===event.kind));
  decoder.frame(time-1);
  assert.deepEqual(JSON.parse(decoder.frame(time)).effects,frame.effects);
  return {kind,event,frame};
});
const backend=process.env.BACKEND||"webgpu";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const out=process.env.REPLAY_SCREENSHOTS||"/tmp";
try{
  const page=await browser.newPage({viewport:{width:830,height:530}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const required=new Set(assets.flatMap(e=>[e.sprite,e.model]).filter(Boolean));
  await page.route(root+"**",async route=>{
    const name=route.request().url().slice(root.length);
    let file=name==="manifest.json"?REPLAY_CATALOG:name==="maps/de_dust2.bsp"?REPLAY_BSP:name==="maps/de_dust2.wad"?REPLAY_WAD:
      required.has(name)||/^gfx\/env\/des[a-z]{2}\.tga$/.test(name)||name==="wads/decals.wad"?REPLAY_ASSETS+"/"+name:null;
    const body=file?await fs.readFile(file).catch(()=>null):null;
    return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await page.goto(process.env.REPLAY_URL||"http://127.0.0.1:8768/");
  await page.evaluate(async({root,backend,assets})=>{
    document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
    const api=await import("../../src/browser/render/view3d.js");
    const manifest=await fetch(root+"manifest.json").then(r=>r.json());
    const bsp=await fetch(root+"maps/de_dust2.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_dust2.wad").then(r=>r.arrayBuffer());
    const view=await api.createView(document.querySelector("#testCanvas"),"de_dust2",bsp,wad,null,manifest,backend,"main");
    await view.loadModels([],[],()=>true,assets);
    window.testTent=async({event,frame,yaw,enabled,age=.15,distance=80,lift=12})=>{
      const a=yaw*Math.PI/180,org=event.origin,cam=[org[0]-Math.cos(a)*distance,org[1]-Math.sin(a)*distance,org[2]+lift];
      const pitch=Math.atan2(lift,distance)*180/Math.PI;
      const p={slot:1,origin:cam,angles:[pitch,yaw,0],health:100,solid:2,fov:90};
      const snapshot={time:event.time+age,players:[p],pov:p,lighting:frame.lighting,entities:[],effects:enabled?[event]:[],decals:[],matchMapCrc:true,replayBob:false};
      return view.render(snapshot,1,false);
    };
  },{root,backend,assets});
  const keys={bloodSprite:"bloodSprites",bloodStream:"bloodParticleVertices",breakModel:"breakFragments"};
  for(const item of groups){
    let matched=false;
    for(const yaw of [0,45,90,135,180,225,270,315]){
      const args={...item,yaw};
      const offResult=await page.evaluate(a=>window.testTent({...a,enabled:false}),args);
      assert.equal(offResult.camera.recordedTentEffects[keys[item.kind]],0);
      const before=await page.locator("#testCanvas").screenshot();
      const onResult=await page.evaluate(a=>window.testTent({...a,enabled:true}),args);
      const n=onResult.camera.recordedTentEffects[keys[item.kind]];
      assert(n>0,item.kind+" did not submit geometry");
      const after=await page.locator("#testCanvas").screenshot();
      if(before.equals(after))continue;
      await page.evaluate(a=>window.testTent({...a,enabled:true,age:-.01}),args);
      const again=await page.evaluate(a=>window.testTent({...a,enabled:true}),args);
      assert.deepEqual(again.camera.recordedTentEffects,onResult.camera.recordedTentEffects);
      const replayed=await page.locator("#testCanvas").screenshot();
      assert.deepEqual(replayed,after,"same event time must reproduce the framebuffer");
      await fs.writeFile(out+"/replay-"+item.kind+"-"+backend+".png",after);
      console.log("Recorded effect",item.kind,"submitted",n,"yaw",yaw,"deterministic framebuffer");
      matched=true;break;
    }
    assert(matched,item.kind+" did not alter a visible framebuffer from any test angle");
  }
  assert.deepEqual(errors,[]);
  console.log("PASS actual recorded sprite, stream, destructible fragment effects",backend);
}finally{
  await browser.close();decoder.free();
}
