import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {HudTimeline,xrayDamagePulses} from "../../src/browser/hud/replay-hud.js";
import {rendererFrame} from "../../src/browser/render/view3d.js";
const health=(time,slot,h)=>({kind:"health",time,slot,health:h});
const actor=(health,slot=1)=>({slot,health,solid:2,flags:0});
const timeline=new HudTimeline([
  {time:0,kind:"identity",slot:1,userId:1,connected:true},
  {time:.01,kind:"team",slot:1,team:"CT"},
  health(.1,1,100),health(1,1,60),health(1.05,1,60),health(1.3,1,40),health(1.4,1,75),health(2,1,10),
  {time:2.1,kind:"team",slot:1,team:"TERRORIST"},health(2.2,1,8),health(2.3,1,7),
  {time:2.4,kind:"identity",slot:1,userId:2,connected:true},health(2.5,1,5),health(2.6,1,4),
  {time:2.7,kind:"roundOutcome",result:"CT"},health(2.8,1,2),health(3,1,1),
  health(3.1,0,100),health(3.2,1,55),health(3.3,1,45),
  {time:3.4,kind:"hudReset",slot:1},health(3.5,1,43),health(3.6,1,42),{time:3.7,kind:"death",victim:1,killer:2},health(3.8,1,0),
  health(4,1,70),health(4.1,1,50),
  ...Array.from({length:300},(_,i)=>({time:4.11+i*.003,kind:"ping",slot:1,ping:30,loss:0})),
]);
const sample=(t,h,cutoff)=>xrayDamagePulses(timeline.at(t),[actor(h)],t,cutoff)[1];
const pulse=(t,h,cutoff)=>{const v=sample(t,h,cutoff);return v?v.extent*v.opacity:0;};
assert.deepEqual(sample(1,60),{extent:.4,opacity:1});
assert.equal(sample(1.25,60).extent,.4);
assert(sample(1.25,60).opacity<1);
assert.deepEqual(sample(1.3,40),{extent:.6,opacity:1});
assert.equal(pulse(.5,100),0);
assert.equal(pulse(1,60),.4);
assert.equal(pulse(1.05,60),.4,"duplicate does not restart/erase");
assert(pulse(1.25,60)<.4&&pulse(1.25,60)>0,"smooth decay");
assert.equal(pulse(1.3,40),.6,"second hit recreates peak");
assert.equal(pulse(1.4,75),0,"heal clears");
assert(pulse(2,10)>.8);assert.equal(pulse(2.1,10),0,"team change");
assert.equal(pulse(2.2,8),0,"unknown new baseline");
assert(pulse(2.3,7)>.9);assert.equal(pulse(2.4,7),0,"slot reused");
assert.equal(pulse(2.5,5),0);assert(pulse(2.6,4)>.9);
assert.equal(pulse(2.7,4),0,"round outcome");assert.equal(pulse(2.8,2),0);
assert(pulse(3,1)>.9);assert.equal(pulse(3.1,100),0,"global HP reset");assert.equal(pulse(3.2,55),0);
assert(pulse(3.3,45)>.5);assert.equal(pulse(3.4,45),0,"HUD reset");
assert.equal(pulse(3.5,43),0);assert(pulse(3.6,42)>.5);
assert.equal(pulse(3.7,42),0,"death");assert.equal(pulse(3.8,0),0);
assert.equal(pulse(4.0,70),0);assert.equal(pulse(4.1,50,4.05),0,"round cutoff invalidates previous-round baseline");
const mid=pulse(4.4,50);assert(mid>0&&mid<.5);
assert.equal(pulse(4.9,50),0,"old damage never stays red");
assert.equal(pulse(4.4,50),mid,"reverse seek through checkpoints deterministic");
assert.equal(pulse(.9,60),0,"no speculative flash");
const frame={players:[actor(20),actor(0,2),actor(null,3),{...actor(25,4),flags:1}],replayXray:true,replayXrayDamage:{1:{extent:.8,opacity:.5}}};
const adapted=rendererFrame(frame);
assert.equal(adapted,frame);
assert.equal(adapted.players[0].health,20);
assert.deepEqual(adapted.replayXrayDamage[1],{extent:.8,opacity:.5});
assert.equal(rendererFrame({...frame,replayXrayDamage:{}}).players[0].health,20);
console.log("PASS deterministic damage envelope, duplicates, heals, team/identity/death/reset boundaries, checkpoint rewind, renderer adapter");
if(process.env.REPLAY_DEM){
  const {initSync,Replay}=await import("../../src/browser/playback/pkg/cstrike_web.js");
  initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
  const dem=new Replay(await fs.readFile(process.env.REPLAY_DEM));while(!dem.step(512)){}
  const events=JSON.parse(dem.events());const tl=new HudTimeline(events);
  const hits=[];for(const e of tl.events){
    if(e.kind!=="health"||!Number.isInteger(e.slot)||e.slot===0||!(e.health>0))continue;
    const s=tl.at(e.time),hit=s.xrayHealthLoss[e.slot];
    if(hit?.time!==e.time||hit.health!==e.health||hits.some(p=>p.time===e.time&&p.slot===e.slot))continue;
    const data=JSON.parse(dem.frame(e.time)),p=data.players.find(p=>p.slot===e.slot&&p.solid!==0);
    if(!p)continue;
    const args=[{...p,health:e.health,flags:s.attrs[e.slot]||0}];
    const peak=xrayDamagePulses(s,args,e.time)[e.slot];
    if(!(peak?.extent>0&&peak.opacity>0))continue;
    if(tl.events.some(r=>r.time>e.time&&r.time<e.time+1&&r.kind==="health"&&r.slot===e.slot&&r.health!==e.health))continue;
    const later=xrayDamagePulses(tl.at(e.time+.95),args,e.time+.95)[e.slot]??0;
    assert.equal(later,0);assert.deepEqual(xrayDamagePulses(tl.at(e.time),args,e.time)[e.slot],peak);
    hits.push({time:e.time,slot:e.slot,health:e.health,peak});
    if(hits.length>=3)break;
  }
  assert(hits.length>0,"real recording has visible recorded HP decrease");
  console.log("PASS actual DEM hit fade/rewind",JSON.stringify(hits));
  dem.free();
}
