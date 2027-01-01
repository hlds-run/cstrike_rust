import assert from "node:assert/strict";
import {knifeCueIndex,knifeViewEvent} from "../../src/browser/hud/replay-hud.js";
const cue=(name,time,extra={})=>({kind:"sound",entity:3,time,channel:1,path:"sound/weapons/knife_"+name+".wav",flags:10,...extra});
const index=knifeCueIndex([
  cue("slash1",1),cue("hitwall1",2,{channel:3}),cue("hit2",3),cue("stab",4),cue("deploy1",5,{channel:3}),
  cue("hit1",6),cue("stab",6),cue("slash2",7,{kind:"stop"}),cue("slash2",8,{flags:64}),cue("slash2",9,{static:true}),cue("slash2",10,{channel:4}),cue("slash2",11,{entity:64}),
  cue("slash2",12,{entity:2}),cue("hit4",12,{entity:2})
]);
assert.deepEqual(index.get(3).map(e=>[e.time,e.knifeAttack]),[[1,"unknown"],[2,"unknown"],[3,"swing"],[4,"stab"],[5,"deploy"],[6,"unknown"]]);
assert.equal(index.get(2)[0].knifeAttack,"swing");
assert.deepEqual(index.get(2)[0].knifeEvidence,["sound/weapons/knife_hit4.wav","sound/weapons/knife_slash2.wav"]);
assert.equal(knifeViewEvent(index,3,3.05,null).knifeAttack,"swing");
const direct={slot:3,time:2.95,weapon:"knife",sequence:7,body:2};
assert.equal(knifeViewEvent(index,3,3.05,direct),direct);
assert.equal(knifeViewEvent(index,3,4.1,direct).knifeAttack,"stab");
assert.equal(knifeViewEvent(index,3,5.1,{...direct,time:4.96}).knifeAttack,"deploy");
const other={slot:3,time:4.1,weapon:"usp",sequence:3};
assert.equal(knifeViewEvent(index,3,4.15,other),other);
assert.equal(knifeViewEvent(index,3,.99,null),null);
assert(index.get(3).every(e=>e.fire===false&&e.muzzleFlash===false&&e.estimatedVariant));
console.log("PASS knife cues distinguish unique hits, preserve direct events and do not claim a button for shared sounds");
