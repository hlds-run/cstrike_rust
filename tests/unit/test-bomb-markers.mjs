import assert from "node:assert/strict";
import {bombPlantMarkers} from "../../src/browser/hud/replay-hud.js";
const events=[
 {time:2,kind:"bombDrop",planted:false},
 {time:3,kind:"bombPickup"},
 {time:8,kind:"bombDrop",planted:true,origin:[1,2,3]},
 {time:8.1,kind:"bombDrop",planted:true,origin:[1,2,3]},
 {time:9,kind:"bombDrop",planted:true,origin:[1,2,3]},
 {time:20,kind:"roundOutcome",result:"CT"},
 {time:22,kind:"bombDrop",planted:true,origin:[1,2,3]},
 {time:22,kind:"bombPickup"},
 {time:90,kind:"bombDrop",planted:true,origin:[3,2,1]}
];
assert.deepEqual(bombPlantMarkers(events).map(e=>e.time),[8,90]);
console.log("PASS exact recorded planted transition, duplicates suppressed, next round preserved");
import {replayTimelineSegments} from "../../src/browser/hud/replay-hud.js";
const timeline={events:[{time:100,kind:"roundOutcome",result:"RESTART"},{time:159,kind:"roundTime",seconds:1},{time:160,kind:"roundTime",seconds:90}],roundStarts:[{time:5},{time:25},{time:110},{time:160}],rounds:[{time:20,result:"CT"},{time:70,result:"TERRORIST"},{time:150,result:"CT"}]};
assert.deepEqual(replayTimelineSegments(timeline,0,180),[
 {start:5,end:20,number:1,result:"CT",reason:"unknown"},{start:20,end:70,number:2,result:"TERRORIST",reason:"unknown"},{start:110,end:150,number:1,result:"CT",reason:"unknown"},{start:150,end:180,number:2,result:null,reason:null}
]);

import {HudTimeline} from "../../src/browser/hud/replay-hud.js";
import {bombPulse} from "../../src/browser/radar/replay-radar.js";
const hud=new HudTimeline(events);
assert.equal(hud.at(9).bomb.time,8);
assert.equal(hud.at(22.5).bomb,null);
assert.equal(hud.at(91).bomb.time,90);
assert.equal(hud.at(9).bomb.time,8);
assert(bombPulse(0)>bombPulse(.55));
