import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {initSync,Replay,map_geometry_with_samples} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline} from "../../src/browser/hud/replay-hud.js";
import {radarRoundBoundaries,radarRoundCutoff} from "../../src/browser/radar/replay-radar.js";
import {chromium} from "playwright";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
async function recording(filename,bsp,points){
  const r=new Replay(await fs.readFile(filename));while(!r.step(256)){}
  const meta=JSON.parse(r.metadata()),tl=new HudTimeline(JSON.parse(r.events())),boundaries=radarRoundBoundaries(tl),seedText=r.overview_seeds(),
    map=JSON.parse(map_geometry_with_samples(await fs.readFile(bsp),seedText,meta.mapCrc));
  const frames=points.map(t=>{const f=JSON.parse(r.frame(t));const state=tl.at(f.time);
    f.players=f.players.map(p=>({...p,team:state.teams[p.slot]??p.team,flags:state.attrs[p.slot]??p.flags,health:state.health[p.slot]??p.health}));
    return {f,state,options:{roundCutoff:radarRoundCutoff(boundaries,f.time,f.roundResetTime),sampleTime:f.sampleTime,trails:f.trails}};
  });
  const seeds=JSON.parse(seedText);
  r.free();return{meta,map,frames,seeds};
}
const dust=await recording(process.env.REPLAY_DEM,process.env.REPLAY_BSP,[112.54,113.7,114.64,115.5,161.5,165.75,165.8]);
const kz=await recording(process.env.KZ_DEM,process.env.KZ_BSP,[688.5185668945314,709.0]);
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
try{
  const page=await b.newPage({viewport:{width:520,height:520},deviceScaleFactor:3});
  await page.route("**/radar-test.html",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><body style='margin:5px'><canvas id='radar' style='width:236px;height:236px'></canvas></body>"}));
  await page.goto(new URL("radar-test.html",process.env.REPLAY_URL).href);
  await page.evaluate(async({dust,kz})=>{
    const {ReplayRadar,radarActors}=await import("../../src/browser/radar/replay-radar.js");
    const radar=new ReplayRadar(),canvas=document.getElementById("radar");window.canvas=canvas;window.radar=radar;
    window.load=(name)=>{const d=name==="dust"?dust:kz;window.recording=d;
      radar.setMap(d.map.polygons,d.map.sites,d.map.landmarks,d.map.playable,name==="dust"?[]:d.seeds);
    };
    window.render=(index,mode="full",solo=false,width=236)=>{
      canvas.style.width=canvas.style.height=width+"px";
      const d=window.recording,{f,state,options}=d.frames[index],players=radarActors(f,state,d.meta);
      const chosen=players.find(p=>p.solid!==0&&p.health!==0)||players[0];window.players=players;window.chosen=chosen;
      radar.draw(canvas,players,chosen?.slot??0,true,null,f.effects,f.entities,f.time,{...options,mode,solo});
      return {...canvas.dataset};
    };
  },{dust,kz});
  await page.evaluate(()=>window.load("dust"));
  const full=await page.evaluate(()=>window.render(0));assert.equal(full.mode,"full");assert(+full.numberedPlayers>1&&+full.numberedPlayers===+full.players,JSON.stringify(full));
  assert(JSON.parse(full.utilityMarkers).some(e=>e.kind==="flash"));
  const reduced=await page.evaluate(()=>window.render(0,"compact"));assert.equal(reduced.mode,"compact");assert.equal(+reduced.numberedPlayers,1);
  const flashLater=await page.evaluate(()=>window.render(1));assert(JSON.parse(flashLater.utilityMarkers).find(e=>e.kind==="flash").alpha<JSON.parse(full.utilityMarkers).find(e=>e.kind==="flash").alpha);
  const he=await page.evaluate(()=>window.render(2));assert(JSON.parse(he.utilityMarkers).some(e=>e.kind==="he"));
  await page.locator("#radar").screenshot({path:"/tmp/radar-he.png"});
  const heLater=await page.evaluate(()=>window.render(3));assert(JSON.parse(heLater.utilityMarkers).find(e=>e.kind==="he").alpha<JSON.parse(he.utilityMarkers).find(e=>e.kind==="he").alpha);
  const smoke=await page.evaluate(()=>window.render(4));assert(JSON.parse(smoke.utilityMarkers).some(e=>e.kind==="smoke"));
  await page.locator("#radar").screenshot({path:"/tmp/radar-smoke.png"});
  const before=await page.evaluate(()=>window.render(5));assert(JSON.parse(before.utilityMarkers).some(e=>e.kind==="smoke"&&Math.abs(e.time-161.247833)<.01));
  const after=await page.evaluate(()=>window.render(6));assert(!JSON.parse(after.utilityMarkers).some(e=>e.kind==="smoke"&&Math.abs(e.time-161.247833)<.01));
  const hit=await page.evaluate(()=>{
    const r=window.radar,cv=window.canvas,hits=r.playerHits.get(cv),box=cv.getBoundingClientRect();
    const first=hits.players.find(p=>!hits.players.some(q=>q.slot!==p.slot&&Math.hypot(p.x-q.x,p.y-q.y)<4));
    return first&&{expected:first.slot,actual:r.hitPlayer(cv,box.left+first.x*box.width/hits.w,box.top+first.y*box.height/hits.h)};
  });assert(hit&&hit.actual===hit.expected);
  const compactMobile=await page.evaluate(()=>window.render(4,"compact",false,78));assert.equal(compactMobile.mode,"compact");assert.equal(+compactMobile.numberedPlayers,1);
  await page.locator("#radar").screenshot({path:"/tmp/radar-compact-mobile.png"});
  await page.evaluate(()=>window.load("kz"));
  const k=await page.evaluate(()=>window.render(0,"full",true,236));assert.equal(k.solo,"true");assert(!("focusZoom" in k));assert(+k.routeSamples>3);assert(k.soloElevation.length>0);
  await page.locator("#radar").screenshot({path:"/tmp/radar-kz.png"});
  const kLater=await page.evaluate(()=>window.render(1,"full",true,236));assert(!("focusZoom" in kLater));assert.equal(k.staticRasters,kLater.staticRasters);assert.equal(k.routeSamples,kLater.routeSamples);
  console.log("PASS actual Dust II and KZ canvas at DPR3, Full/Compact numbers, flash/HE fade, round reset, clickable drawn marker, solo no dynamic zoom, cached elevation/coverage raster", {hit,kzSamples:k.routeSamples,z:[k.soloElevation,kLater.soloElevation],siteFootprints:full.siteFootprints});
}finally{await b.close();}
