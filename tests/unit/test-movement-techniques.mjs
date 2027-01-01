import assert from "node:assert/strict";
import fs from "node:fs";
import {MovementTechniqueDetector,movementTechniqueReports,mergeTechniqueEvents,movementTechniqueMap} from "../../src/browser/movement/replay-movement-techniques.js";
import {readMovementRange} from "../../src/browser/movement/replay-jump-stats.js";
const row=(time,z,ground,buttons=0,vertical=0,horizontal=250,extra={})=>({time,sample:{source:"recordedRefdef",identity:1,origin:[time*horizontal,0,z],velocity:[horizontal,0,vertical],ground,buttons,water:0,...extra}});
const detects=(rows,resets=[])=>new MovementTechniqueDetector(resets).push(rows);
const jumpbug=[row(0,40,false,4,-520),row(.01,35,false,2,250),row(.02,37.5,false,0,242)];
assert.deepEqual(detects(jumpbug).map(e=>[e.kind,e.source]),[["jumpbug","candidate"]]);
const edge=[row(0,70,false,0,-240),row(.01,45,false,0,-260),row(.02,42,false,0,-4),row(.03,41.9,false,0,-12)];
assert.deepEqual(detects(edge).map(e=>[e.kind,e.time,e.source]),[["edgebug",.02,"candidate"]]);assert.match(mergeTechniqueEvents(detects(edge),[],[{time:.02,healthTaken:1}])[0].evidence,/1 HP damage recorded nearby/);
const bunny=[row(0,14,false,0,-210),row(.01,12,true,0,0),row(.02,12,true,0,0),row(.03,14,false,2,250)];
assert.deepEqual(detects(bunny).map(e=>[e.kind,e.source]),[["bhop","observed"]]);
assert.equal(detects([row(0,40,false,0,-130),row(.01,39,false,2,250)])[0].source,"candidate");
assert.equal(detects([row(0,40,false,4,-520),row(.10,35,false,2,250)]).length,0,"coarse movement cannot prove a bug");
assert.equal(detects(jumpbug,[.005]).length,0,"reset boundary");
assert.equal(detects([jumpbug[0],{...jumpbug[1],sample:{...jumpbug[1].sample,origin:[300,300,300]}}]).length,0,"teleport");
assert.equal(detects([jumpbug[0],{...jumpbug[1],sample:{...jumpbug[1].sample,water:1}}]).length,0,"water");
assert.equal(detects([jumpbug[0],{...jumpbug[1],sample:{...jumpbug[1].sample,source:"storedEntityPose"}}]).length,0,"HLTV cannot infer original input");
const duckhop=[row(0,12,true,4),row(.01,13,false,0,60)];assert.equal(detects(duckhop)[0].kind,"duckhop");
const stream=new MovementTechniqueDetector();assert.deepEqual([...stream.push(edge.slice(0,3)),...stream.push(edge.slice(2))],detects(edge),"chunk overlap deterministic");
const receipt={kind:"hud",time:.04,format:"Successful JumpBug was made!\nFall Distance: 200 units\nFall Speed: 540 u/s\nEngine FPS: 100"};
const reports=movementTechniqueReports([receipt,{...receipt,kind:"chat"}],0,1);assert.equal(reports.length,1);assert.equal(mergeTechniqueEvents(detects(jumpbug),reports)[0].source,"candidate+hud");
assert(movementTechniqueMap({hltv:false,localSlot:1,map:"kz_ea_highblock"}));assert(movementTechniqueMap({hltv:false,localSlot:1,map:"drewbie_longjumps"}));assert(!movementTechniqueMap({hltv:true,localSlot:1,map:"bkz_goldbhop"}));assert(!movementTechniqueMap({hltv:false,localSlot:1,map:"de_train"}));
console.log("PASS synthetic jumpbug/edgebug candidates, sampled hops, duck hop, HUD receipts, no gaps/teleports/water inference");
if(process.env.REPLAY_KZ){
 const {initSync,Replay}=await import("../../src/browser/playback/pkg/cstrike_web.js");initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
 const replay=new Replay(fs.readFileSync(process.env.REPLAY_KZ));while(!replay.step(512)){}
 const meta=JSON.parse(replay.metadata()),start=meta.playbackStart??meta.start,end=meta.end;
 replay.frame(start);
 const scan=step=>{const detector=new MovementTechniqueDetector();let events=[];for(let t=start;t<end;t+=step)events.push(...detector.push(readMovementRange(replay,meta.localSlot,t,Math.min(end,t+step))));return {count:detector.count,events};};
 const s=scan(2.5),other=scan(1.7);
 assert.deepEqual(s,other,"full recorded range and chunk size produce same events");
 assert(s.count>10000);assert(s.events.filter(e=>e.kind==="bhop").length>20);
 const edge=s.events.find(e=>e.kind==="edgebug");assert(edge&&Math.abs(edge.time-844.086669921875)<.001);assert.equal(edge.source,"candidate");
 console.log("PASS actual Highblock",s.count,"samples,",s.events.length,"markers; candidate at playback",edge.time-start,edge.evidence);
 replay.free();
}
