import assert from 'node:assert/strict';
import {HudTimeline} from '../../src/browser/hud/replay-hud.js';
const rows=[
 {time:1,kind:'hudFlags',slot:1,flags:0x7f},
 {time:2,kind:'nightVisionToggle',slot:1,enabled:true},
 {time:3,kind:'flashlightToggle',slot:1,enabled:true,battery:75},
 {time:4,kind:'flashlightBattery',slot:1,battery:30},
 {time:5,kind:'trainPosition',slot:1,position:4},
 {time:6,kind:'nightVisionToggle',slot:null,enabled:false},
 {time:7,kind:'hudReset',slot:1},
 {time:8,kind:'identity',slot:1,userId:2,connected:false},
];
const t=new HudTimeline(rows);
assert.deepEqual(t.at(.5).localVisuals,{});
assert.deepEqual(t.at(6).localVisuals[1],{flags:127,nightVision:true,flashlight:true,battery:30,trainPosition:4});
assert.deepEqual(t.at(7).localVisuals[1],{flags:64,nightVision:false,flashlight:false,battery:100,trainPosition:4});
assert.deepEqual(t.at(8).localVisuals,{});
assert.equal(t.at(2).localVisuals[1].nightVision,true);assert.equal(t.at(2).localVisuals[1].flashlight,undefined);
assert.equal(t.at(6).localVisuals[2],undefined);
console.log('PASS local visual HUD reset/seek/identity and unassigned HLTV isolation');
import {localVisualAt,nightVisionEnabled,localNightVisionLight} from '../../src/browser/hud/replay-hud.js';
const player={slot:1,pov:true},meta={hltv:false,localSlot:1};
assert.equal(localVisualAt(t.at(6),meta,player).battery,30);
assert.equal(localVisualAt(t.at(6),{...meta,hltv:true},player),null);
assert.equal(localVisualAt(t.at(6),meta,{...player,pov:false}),null);
assert.equal(localVisualAt(t.at(6),meta,player,true),null);
assert.equal(localVisualAt(t.at(6),meta,{...player,slot:2}),null);
assert.equal(nightVisionEnabled(t.at(6).localVisuals[1]),false,'HIDEHUD_ALL suppresses night vision');
const nvg={nightVision:true,flags:0};assert.equal(nightVisionEnabled(nvg),true);
assert.deepEqual(localNightVisionLight(nvg,{time:3,pov:{origin:[1,2,3]}}),{kind:'dlight',time:3,window:.1,origin:[1,2,3],radius:775,decay:0,color:[1,20,1],estimated:true,source:'localNightVisionPresentation'});
assert.equal(localNightVisionLight({nightVision:true,flags:4},{time:3,pov:{origin:[1,2,3]}}),null);
assert.equal(localNightVisionLight(nvg,{time:3,pov:{origin:[1,2,NaN]}}),null);
assert.equal(localNightVisionLight(null,{time:3,pov:{origin:[1,2,3]}}),null);
console.log('PASS default night vision presentation scoped to recorded local camera');
