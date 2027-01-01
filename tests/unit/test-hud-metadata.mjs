import assert from 'node:assert/strict';import {HudTimeline} from '../../src/browser/hud/replay-hud.js';import {stereoGain} from '../../src/browser/audio/replay-audio.js';
const d=new HudTimeline([
 {time:0,kind:"identity",slot:1,userId:2,connected:true},
 {time:1,kind:"location",slot:1,location:"Bombsite A"},
 {time:2,kind:"spectator",slot:1,spectating:true},
 {time:2,kind:"statusIcon",slot:1,name:"c4",status:2,color:[255,128,0]},
 {time:2,kind:"statusIcon",slot:null,name:"buyzone",status:1,color:[0,255,0]},
 {time:3,kind:"damageReceived",slot:1,healthTaken:20,armorTaken:5},
 {time:4,kind:"damageReceived",slot:null,healthTaken:90,armorTaken:90},
 {time:4,kind:"bombDrop",planted:true,origin:[0,0,0]},
 {time:5,kind:"statusIcon",slot:1,name:"c4",status:0,color:null},
 {time:6,kind:"showTimer"},
 {time:7,kind:"identity",slot:1,userId:3,connected:true}
]);
let s=d.at(4.5);assert.equal(s.locations[1],"Bombsite A");assert.equal(s.spectating[1],true);assert.deepEqual(s.damageReceived[1],{health:20,armor:5});assert.equal(s.damageReceived.null,undefined);assert.equal(s.statusIcons[1].c4.status,2);assert.equal(s.statusIcons.null,undefined);assert.equal(s.timerShown,false);
assert.equal(d.at(5.5).statusIcons[1].c4,undefined);assert.equal(d.at(6.5).timerShown,true);
assert.equal(d.at(7.5).locations[1],undefined);assert.equal(d.at(7.5).damageReceived[1],undefined);assert.equal(d.at(4.5).locations[1],"Bombsite A");
const cue={source:"recordedReload",entity:1,volume:.7,origin:[0,0,0],attenuation:0};
assert.deepEqual(stereoGain(cue,{slot:1,origin:[0,0,0]}),[.7,.7]);assert.deepEqual(stereoGain(cue,{slot:2,origin:[0,0,0]}),[0,0]);
console.log("PASS seek-stable recorded HUD metadata, recipient-local damage and reload isolation");
