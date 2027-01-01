import assert from "node:assert/strict";
import {recordedCameraPlayer,resolveHltvFollow,localPredictionPose} from "../../src/browser/hud/replay-hud.js";
import {radarActors} from "../../src/browser/radar/replay-radar.js";
const actor=(slot,team,solid=3)=>({slot,team,solid,origin:[slot*100,0,0],angles:[0,0,0],weapon:"models/p_ak47.mdl"});
const one=actor(1,"TERRORIST"),two=actor(2,"CT"),three=actor(3,"TERRORIST"),four=actor(4,"TERRORIST");
const teams={1:"TERRORIST",2:"CT",3:"TERRORIST",4:"TERRORIST"};
const frame={players:[one,two,three,four]};
assert.strictEqual(resolveHltvFollow(frame,1,teams),one);
const died={players:[{...one,solid:0,health:1},two,three,four]};
assert.strictEqual(resolveHltvFollow(died,1,teams),three); // packet death beats stale HP
assert.strictEqual(resolveHltvFollow({...died,players:[two,three,four]},1,teams),three);
assert.strictEqual(resolveHltvFollow({...died,players:[two,four]},1,teams),four);
assert.strictEqual(resolveHltvFollow({...died,players:[two]},1,teams),two);
assert.strictEqual(resolveHltvFollow(died,1,teams,true),died.players[0]); // explicit chase
assert.strictEqual(resolveHltvFollow({players:[two]},1,teams,true),undefined);
assert.strictEqual(resolveHltvFollow({players:[{...one,solid:0}]},1,teams),undefined);
assert.strictEqual(resolveHltvFollow(frame,1,teams),one); // rewind retains anchor
const pov={slot:1,viewEntity:1,cameraPlayer:3,observerMode:4,observerTarget:3,origin:[300,0,17],angles:[0,0,0],
  health:0,viewModel:"models/v_ak47.mdl",simulationOrigin:[100,0,0]};
assert.equal(recordedCameraPlayer(pov),3);
assert.equal(recordedCameraPlayer({...pov,cameraPlayer:4}),4);
assert.equal(recordedCameraPlayer({...pov,cameraPlayer:null}),null);
assert.equal(recordedCameraPlayer({slot:1,viewEntity:1}),1);
assert.strictEqual(radarActors({...frame,pov}),frame.players); // do not move corpse to the target camera
assert.equal(localPredictionPose({...pov,health:100},{source:"recordedLocalPrediction",slot:1,weapon:"ak47",sequence:3,body:0,time:1},1.1).eventTime,null);
console.log("PASS deterministic recorded POV owner, no stale recorder prediction/radar, HLTV alive target/death/absence/rewind and explicit chase");
