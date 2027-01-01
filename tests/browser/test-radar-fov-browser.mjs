import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline,recordedCameraPlayer} from "../../src/browser/hud/replay-hud.js";
import {RadarFovIndex,observedRadarFov} from "../../src/browser/radar/replay-radar.js";
import {chromium} from "playwright";
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const frames={};
for(const [kind,path] of [["hltv",process.env.REPLAY_DEM],["pov",process.env.POV_DEM]]){
 const r=new Replay(await fs.readFile(path));while(!r.step(256)){}
 const events=[...JSON.parse(r.events()),...JSON.parse(r.local_hud_events())],index=new RadarFovIndex(events),tl=new HudTimeline(events);
 const zoom=events.find(e=>e.kind==="fov"&&e.slot>0&&e.fov===40&&index.at(e.slot,e.time-.2)?.recorded===90);
 const second=events.find(e=>e.kind==="fov"&&e.slot===zoom.slot&&e.fov===10&&e.time>zoom.time);
 const reopen=events.find(e=>e.kind==="fov"&&e.slot===zoom.slot&&e.fov===90&&e.time>second.time);
 frames[kind]=[zoom.time-.2,zoom.time+.06,zoom.time+.22,second.time+.2,reopen.time+.2].map(time=>{
   const f=JSON.parse(r.frame(time)),local=f.pov,state=tl.at(f.time);
   const p=local?{slot:recordedCameraPlayer(local),pov:true,origin:local.simulationOrigin,angles:local.angles,health:local.health,solid:2}:f.players.find(p=>p.slot===zoom.slot);
   const fov=observedRadarFov(index,f,p,false,state.fov[p.slot],1024,768);
   return {p,camera:{origin:p.origin,angles:p.angles,fov},time:f.time};
 });
 r.free();
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:520,height:520},deviceScaleFactor:3});
 await page.route("**/radar-fov-test.html",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><canvas id='radar' style='width:236px;height:236px'></canvas>"}));
 await page.goto(new URL("radar-fov-test.html",process.env.REPLAY_URL).href);
 const measured=await page.evaluate(async frames=>{
   const {ReplayRadar}=await import("../../src/browser/radar/replay-radar.js");
   const radar=new ReplayRadar(),canvas=document.getElementById("radar"),out={};
   window.draw=(f)=>{
     radar.draw(canvas,[f.p],f.p.slot,true,f.camera,[],[],f.time,{mode:"full",solo:true});
     return {angle:Number(canvas.dataset.sectorFov),base:Number(canvas.dataset.recordedFov),source:canvas.dataset.sectorSource};
   };
   window.frames=frames;
   for(const kind of Object.keys(frames))out[kind]=frames[kind].map(window.draw);
   return out;
 },frames);
 for(const kind of ["hltv","pov"]){
   assert.deepEqual(measured[kind].map(s=>s.angle),[90,65,40,10,90]);
   assert.deepEqual(measured[kind].map(s=>s.base),[90,40,40,10,90]);
   assert(measured[kind].every(s=>s.source===(kind==="hltv"?"recordedPlayer":"recordedPov")));
 }
 const paused=await page.evaluate(()=>[window.draw(window.frames.hltv[3]),window.draw(window.frames.hltv[1]),window.draw(window.frames.pov[0]),window.draw(window.frames.hltv[3])]);
 assert.deepEqual(paused[0],paused[3]);assert.equal(paused[1].angle,65);assert.equal(paused[2].angle,90);
 const reset=await page.evaluate(()=>{const f=window.frames.hltv[3];window.draw({...f,camera:{...f.camera,fov:null}});return document.getElementById("radar").dataset.sectorFov});
 assert.equal(reset,undefined);
 for(const [i,name] of [[0,"wide"],[1,"transition"],[2,"scope"],[3,"double"]]){
   await page.evaluate(i=>window.draw(window.frames.hltv[i]),i);await page.locator("#radar").screenshot({path:`/tmp/radar-fov-${name}.png`});
 }
 console.log("PASS actual HLTV markeloff and POV AWP DPR3 canvas sector, seek/paused/camera switch determinism and unknown FOV suppression",measured);
}finally{await browser.close()}
