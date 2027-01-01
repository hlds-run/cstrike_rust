import assert from 'node:assert/strict';
import {HudTimeline,equipmentAt} from '../../src/browser/hud/replay-hud.js';
const h=(time,slot,health)=>({time,kind:"health",slot,health});
const t=new HudTimeline([
  {time:0,kind:"identity",slot:2,userId:10,connected:true},
  h(1,2,100),h(2,2,79),h(2,2,79),h(3,2,0),h(4,2,100),h(5,2,45),
  {time:5,kind:"armor",slot:2,armor:76}, {time:6,kind:"death",victim:2,killer:1},
  h(7,0,100),h(8,2,22),h(9,2,17), // first after global reset is a baseline, not a loss
  ...Array.from({length:300},(_,i)=>({time:10+i*.01,kind:"ping",slot:2,ping:30,loss:0})),
  {time:14,kind:"roundOutcome",result:"RESTART"},h(15,2,100),h(16,2,70),
  {time:17,kind:"identity",slot:2,userId:12,connected:true},h(18,2,100),h(19,2,96),
]);
assert.equal(t.at(1).observedHealthLoss[2],undefined);
assert.equal(t.at(5).observedHealthLoss[2],155);
assert.equal(equipmentAt(t.at(5),2).armor,76);
assert.equal(equipmentAt(t.at(6),2).armor,null,"no stale armor on dead player");
assert.equal(t.at(13).observedHealthLoss[2],160);
assert.equal(t.at(14).observedHealthLoss[2],undefined);
assert.equal(t.at(16).observedHealthLoss[2],30);
assert.equal(t.at(19).observedHealthLoss[2],4);
assert.equal(t.at(5).observedHealthLoss[2],155,"rewind stable");
assert.equal(t.at(13).observedHealthLoss[2],160,"checkpoint replay stable");
console.log('PASS observed health loss (not attributed damage), dedup, respawn, reset, reconnect, checkpoint and stale armor clear');
