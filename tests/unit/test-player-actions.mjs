import assert from "node:assert/strict";
import {playerActionState,inferHltvJump} from "../../src/browser/hud/replay-player-actions.js";
const meta={hltv:false,localSlot:1},frame={time:2,pov:{slot:1,usercmd:{buttons:(1<<0)|(1<<3)|(1<<10)|(1<<1)|(1<<2)}}},p={slot:1,pov:true};
const actual=playerActionState(meta,frame,p);
assert.equal(actual.source,"recorded");assert.deepEqual(actual.keys,{W:true,A:false,S:false,D:true,Space:true,Ctrl:true,M1:true,M2:false,E:false,R:false});
assert.equal(playerActionState(meta,frame,{slot:2,pov:true}).source,"unavailable");
assert.equal(playerActionState(meta,frame,p,true).source,"unavailable");
const motion=playerActionState({hltv:true},{time:2},{slot:2,solid:3,velocity:[250,-120,0],angles:[0,0,0],hull:1,viewEvent:{time:1.9,fire:true}});
assert.equal(motion.source,"estimated");assert.deepEqual(motion.keys,{W:true,S:false,D:true,A:false,Ctrl:true});assert.equal(motion.fire,true);assert.equal(motion.keys.M1,undefined);assert.equal(motion.keys.Space,undefined);
assert.deepEqual(playerActionState({hltv:true},{time:2},{slot:2,velocity:[0,200,0],angles:[0,90,0],hull:0}).keys,{W:true,S:false,D:false,A:false,Ctrl:false});
assert.equal(playerActionState({hltv:true},{time:2},{slot:2,solid:0,velocity:[250,0,0],angles:[0,0,0],hull:1}).source,"unavailable");
assert.equal(playerActionState({hltv:true},{time:2},{slot:2}).source,"unavailable");
console.log("PASS exact recorded actions and labeled HLTV motion/pose only; no fragile input attribution or fabricated jump/attack");

const trajectory=(velocities,{hull=0,dt=.1}={})=>{
 let origin=[0,0,0];const sample=()=>({source:"storedEntityPose",identity:42,origin:[...origin],hull});
 return [{time:0,sample:sample()},...velocities.map((v,i)=>{origin=origin.map((n,j)=>n+v[j]*dt);return {time:(i+1)*dt,sample:sample()};})];
};
const estimate=(rows,cutoff)=>inferHltvJump(rows,rows.at(-1).time,cutoff);
const groundedJump=trajectory([[220,0,0],[220,0,200],[220,0,120],[220,0,40]]);
const bounce=trajectory([[220,0,-180],[260,0,190],[250,0,115],[240,0,35]]);
const climb=trajectory([[0,0,160],[0,0,170],[220,0,100],[220,0,20]]);
assert.equal(estimate(groundedJump).kind,"upward");
assert.equal(estimate(bounce).kind,"upward");
assert.equal(estimate(climb).kind,"climbDeparture");
assert.equal(estimate(trajectory([[100,0,0],[100,0,-80],[100,0,-160],[100,0,-240]])),null,"fall is not a jump");
assert.equal(estimate(trajectory([[100,0,0],[100,0,180],[100,0,0]])),null,"one stair step is not a jump");
assert.equal(estimate(trajectory([[0,0,160],[0,0,170],[15,0,100],[15,0,20]])),null,"climb and fall without lateral impulse");
assert.equal(estimate(trajectory([[0,0,160],[0,0,170],[220,0,170],[220,0,170]])),null,"climb with lateral motion is not ballistic");
assert.equal(estimate(trajectory([[0,0,0],[0,0,4500],[0,0,100]])),null,"teleport");
for(const invalid of [{sample:null},{sample:{...groundedJump[1].sample,identity:43}},{sample:{...groundedJump[1].sample,hull:1}},{time:.31}]){
 const rows=groundedJump.map(r=>structuredClone(r));Object.assign(rows[1],invalid);assert.equal(estimate(rows),null);
}
assert.equal(estimate(groundedJump,.3),null,"round reset cuts history");
assert.equal(inferHltvJump(groundedJump,1),null,"stale time");
const late=trajectory([[220,0,0],[220,0,200],[220,0,120],[220,0,40],[220,0,-40],[220,0,-120]]);
assert.equal(estimate(late),null,"pulse expires while airborne");
const cue=estimate(groundedJump),at=groundedJump.at(-1).time;
const f={time:at,sampleTime:at,estimatedJump:{slot:2,sampleTime:at,estimate:cue}};
const p2={slot:2,solid:3,velocity:[250,0,0],angles:[0,0,0],hull:0};
assert.equal(playerActionState({hltv:true},f,p2).keys.Space,true);
assert.equal(playerActionState({hltv:true},f,p2).jump,"upward");
assert.equal(playerActionState({hltv:true},f,{...p2,slot:3}).keys.Space,undefined);
assert.equal(playerActionState({hltv:true},{...f,sampleTime:at+.1},p2).keys.Space,undefined);
assert.equal(playerActionState({hltv:true},f,{...p2,solid:0}).source,"unavailable");
assert.equal(playerActionState(meta,{...frame,estimatedJump:{slot:1,sampleTime:2,estimate:cue}},p).source,"recorded");
console.log("PASS conservative upward/bhop and climb-departure cues, with stale/gap/dead/teleport/pose/round guards and bounded pulse");
