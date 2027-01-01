import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline,recordedCameraPlayer} from "../../src/browser/hud/replay-hud.js";
import {RadarFovIndex,horizontalRadarFov,observedRadarFov} from "../../src/browser/radar/replay-radar.js";
const approx=(a,b,tol=.001)=>assert(Math.abs(a-b)<tol,`${a} != ${b}`);
const index=new RadarFovIndex([
 {kind:"fov",slot:0,time:1,fov:90},
 {kind:"identity",slot:2,time:2,userId:2,connected:true},
 {kind:"fov",slot:1,time:3,fov:40},
 {kind:"fov",slot:1,time:3.03,fov:40}, // repeated receipt does not restart
 {kind:"fov",slot:1,time:3.22,fov:10},
 {kind:"fov",slot:1,time:4,fov:90},
 {kind:"identity",slot:2,time:5,userId:3,connected:true}
]);
assert.equal(index.at(1,0),null);assert.equal(index.at(1,2).recorded,90);
assert.equal(index.at(1,3).recorded,40);approx(index.at(1,3).display,90);
approx(index.at(1,3.06).display,65);approx(index.at(1,3.12).display,40);
approx(index.at(1,3.28).display,25);
assert.equal(index.at(2,3.28).display,90);assert.equal(index.at(2,5),null);
assert.deepEqual(index.at(1,3.28),index.at(1,3.28));approx(index.at(1,3.06).display,65);
approx(horizontalRadarFov(90,1024,768),90);approx(horizontalRadarFov(90,1920,1080),106.2602047);approx(horizontalRadarFov(10,1920,1080),13.3058,.002);
assert.equal(observedRadarFov(index,{time:3.06},{slot:1,fov:90},false,null),null);
assert.equal(observedRadarFov(index,{time:3.06},{slot:1,fov:40},true,40),null);
assert.equal(observedRadarFov(index,{time:3.06},{slot:0,fov:40},false,40),null);
const h=observedRadarFov(index,{time:3.06},{slot:1,fov:40},false,40,1024,768);assert.equal(h.source,"recordedPlayer");approx(h.angle,65);
const exact=observedRadarFov(index,{time:3.06,pov:{slot:1,cameraPlayer:1,fov:10}},{slot:1,pov:true},false,40,1024,768);assert.equal(exact.recorded,10);approx(exact.angle,10);
if(process.env.REPLAY_DEM&&process.env.POV_DEM){
  initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
  const data={};
  for(const [name,file] of [["hltv",process.env.REPLAY_DEM],["pov",process.env.POV_DEM]]){
    const replay=new Replay(await fs.readFile(file));while(!replay.step(256)){}
    const meta=JSON.parse(replay.metadata()),events=[...JSON.parse(replay.events()),...JSON.parse(replay.local_hud_events())].sort((a,b)=>a.time-b.time),timeline=new HudTimeline(events),fovs=new RadarFovIndex(events);
    const zoom=events.find(e=>e.kind==="fov"&&e.slot>0&&e.fov===40&&fovs.at(e.slot,e.time-.2)?.recorded===90);
    assert(zoom, `${name} expected actual 90->40 FOV event`);
    const slot=zoom.slot;
    const at=time=>{
      const frame=JSON.parse(replay.frame(time)),pov=meta.hltv?null:frame.pov;
      const chosen=pov?{slot:recordedCameraPlayer(pov),pov:true}:frame.players.find(p=>p.slot===slot);
      const state=timeline.at(frame.time);
      const v=observedRadarFov(fovs,frame,chosen,false,state.fov[chosen?.slot],1024,768);
      return {time:frame.time,chosen:chosen?.slot,v,name:frame.roster.find(p=>p.slot===chosen?.slot)?.name};
    };
    const before=at(zoom.time-.2),during=at(zoom.time+.06),after=at(zoom.time+.22);
    assert.equal(before.v?.recorded,90);
    assert.equal(during.v?.recorded,40);
    assert(during.v.display>40&&during.v.display<90,JSON.stringify(during));
    approx(after.v?.angle,40);
    const double=events.find(e=>e.kind==="fov"&&e.slot===slot&&e.fov===10&&e.time>zoom.time);
    assert(double);const narrow=at(double.time+.2);approx(narrow.v?.angle,10);
    const reopen=events.find(e=>e.kind==="fov"&&e.slot===slot&&e.fov===90&&e.time>double.time);
    assert(reopen);const wide=at(reopen.time+.2);approx(wide.v?.angle,90);
    assert.deepEqual(at(zoom.time+.06),during);assert.deepEqual(at(double.time+.2),narrow);
    data[name]={slot,actor:before.name,zoom:zoom.time,double:double.time,reopen:reopen.time,angles:[before.v.angle,during.v.angle,after.v.angle,narrow.v.angle,wide.v.angle]};
    replay.free();
  }
  console.log("Actual recorded HLTV/POV native optics",data);
}
console.log("PASS deterministic recorded FOV transition (no fake 90 degree defaults), source isolation, zero-slot broadcast, identity reset, and widescreen geometry.");
