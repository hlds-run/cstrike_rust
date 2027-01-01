import assert from "node:assert/strict";
import {collectJumps,readMovementRange,JumpWindowIndex} from "../../src/browser/movement/replay-jump-stats.js";
const row=(time,ground,vx,vy,vz,buttons=0,yaw=0,origin=[time*200,0,ground?0:30],extra={})=>({time,sample:{source:"recordedRefdef",identity:1,ground,velocity:[vx,vy,vz],water:0,buttons,commandAngles:[0,yaw,0],origin,...extra}});
const rows=[row(0,false,200,0,-200),row(.01,true,200,0,0),row(.02,true,200,0,0,2),
 row(.03,false,250,0,270,2|512,179),row(.04,false,260,0,250,512,-179),row(.05,false,265,0,220,512,-177),
 row(.06,false,263,0,200,512|1024,-178),row(.07,false,273,0,180,1024,-180),
 row(.12,false,280,0,-10,1024,176),row(.20,true,240,0,0)];
const [j]=collectJumps(rows);assert(j);assert.equal(j.fog.label,"2");assert.equal(j.fog.quality,"fair");assert.equal(j.start,.03);assert.equal(j.end,.20);assert.equal(j.pre,250);assert.equal(j.peak,280);assert.equal(j.net,30);assert.equal(j.gain,32);assert.equal(j.loss,2);assert.equal(j.sync,80);assert.equal(j.strafes,2);assert.equal(j.inputMatch,80);assert.equal(j.overlapMs,10);assert.equal(j.groups[0].seekTime,.04);assert.equal(j.points[1].yawDelta,2);
assert.equal(j.trace[0].time,0);assert.equal(j.trace.at(-1).time,j.end);
assert.equal(j.trace.find(p=>p.time===.02).jump,true);
assert.equal(j.trace.find(p=>p.time===.02).ground,true);
assert.equal(j.trace.find(p=>p.time===.03).ground,false);
assert.equal(j.trace.find(p=>p.time===.03).duck,false);
const withMissingInput=collectJumps(rows.map((r,i)=>i===1?{...r,sample:{...r.sample,buttons:null}}:r))[0];
assert.equal(withMissingInput.trace.find(p=>p.time===.01).duck,null);
assert.equal(withMissingInput.trace.find(p=>p.time===.01).jump,null);
assert.equal(collectJumps(rows,[.005])[0].prepStart,.01,"preparation cannot cross reset");
assert.equal(collectJumps(rows,[.1]).length,0,"reset splits jump");
assert.equal(collectJumps(rows.map((r,i)=>i===4?{...r,sample:null}:r)).length,0,"missing native sample splits jump");
assert.equal(collectJumps(rows.map((r,i)=>i===4?{...r,sample:{...r.sample,water:1}}:r)).length,0,"water excluded");
assert.equal(collectJumps(rows.map((r,i)=>i===4?{...r,sample:{...r.sample,identity:2}}:r)).length,0);
assert.equal(collectJumps(rows.map((r,i)=>i===4?{...r,sample:{...r.sample,origin:[900,0,0]}}:r)).length,0,"teleport splits");
assert.equal(collectJumps(rows.map(r=>({...r,sample:{...r.sample,source:"storedEntityPose"}}))).length,0);
assert.equal(collectJumps(rows.slice(3)).length,0,"no complete known takeoff");
assert.equal(collectJumps(rows.slice(0,-1)).length,0,"no landing");
assert.equal(collectJumps(rows.map((r,i)=>i===4?{...r,sample:{...r.sample,commandAngles:null}}:r))[0].inputMatch,null);
assert.equal(collectJumps(rows.slice(1))[0].fog.label,"≥2");
const all=Array.from({length:1001},(_,i)=>row(i/400,true,100,0,0));
const stub={movement_history(t,ms){const inRange=all.filter(r=>r.time>=t-ms/1000&&r.time<=t);return JSON.stringify({rows:inRange.slice(-320),truncated:inRange.length>320})}};
assert.deepEqual(readMovementRange(stub,1,0,2.5),all,"walk capped histories without decimation");
let calls=0;const demo={movement_history(t,ms){calls++;return JSON.stringify({rows:rows.filter(r=>r.time>=t-ms/1000&&r.time<=t)})}};
const idx=new JumpWindowIndex();assert.equal(idx.at(demo,1,.10,0,.20,[]).jump,null,"do not reveal a future landing in live HUD");
assert.equal(idx.at(demo,1,.20,0,.20,[]).jump.end,.20);const before=calls;idx.at(demo,1,.19,0,.20,[]);assert.equal(calls,before,"same stored window cached");
assert.equal(idx.search(demo,{slot:1,time:.10,direction:0,start:0,end:.20,resets:[]}).jump.start,.03);assert.equal(idx.search(demo,{slot:1,time:.03,direction:1,start:0,end:.20,resets:[]}).jump,null);
console.log("PASS exact gains/losses, yaw wrap and input match; FOG, discontinuity, no future landing, bounded native histories, navigation");

const followOpts={slot:1,start:0,end:.20,resets:[]};
assert.equal(idx.follow(demo,{...followOpts,time:.1}).jump.start,.03);
assert.equal(idx.follow(demo,{...followOpts,time:.015}).jump,null,"lead-in is not an active jump");
assert.equal(idx.follow(demo,{...followOpts,time:.015}).to,.03);
const followCalls=calls;idx.follow(demo,{...followOpts,time:.12});assert.equal(calls,followCalls,"follow reuses a stored bin");
