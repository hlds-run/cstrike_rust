import assert from 'node:assert/strict';import {HudTimeline,equipmentAt} from '../../src/browser/hud/replay-hud.js';
const o=(value,t,frame=t*10)=>({value,observedTime:t,observedFrame:frame,sourcePacketSequence:frame+100});
const snapshot=(time,{active=null,inventory=null,weapons=[]}={})=>({kind:'localEquipmentSnapshot',slot:1,time,active,inventory,weapons});
const w=(weaponIndex,id,clip=null,reloading=null)=>({weaponIndex,id,clip,reloading});
const hud=(time,weaponId,clip)=>({kind:'activeWeapon',slot:1,time,weaponId,clip});
const timeline=new HudTimeline([
 {kind:'identity',slot:1,time:0,connected:true,userId:2},
 snapshot(1,{active:o(16,1),inventory:o((1<<16)|(1<<29),1),weapons:[w(7,o(16,1),o(12,1))]}),
 {kind:'hudReset',slot:1,time:1.5},
 {kind:'ammo',slot:1,time:2,type:6,count:24},hud(2,16,12),
 snapshot(3,{active:o(16,1),inventory:o((1<<16)|(1<<29),1),weapons:[w(7,o(16,1),o(11,3),o(true,3))]}),
 hud(3,16,10), // original HUD wins the equal-time disagreement
 snapshot(4,{active:o(16,1),inventory:o((1<<16)|(1<<29),1),weapons:[w(7,o(16,1),o(9,4),o(false,4))]}),
 snapshot(5,{active:o(16,1),inventory:o((1<<16)|(1<<29),1),weapons:[w(7,o(16,1),null,null)]}), // base not known for clip
 snapshot(6,{active:o(29,6),inventory:o((1<<16)|(1<<29),1),weapons:[w(1,o(29,6),o(null,6))]}),
 snapshot(7,{active:o(0,7),inventory:o(0,7)}),
 snapshot(8,{active:o(16,8),inventory:o(1<<16,8),weapons:[w(2,o(16,8),o(5,8))]}),
 {kind:'death',killer:2,victim:1,time:9},
 snapshot(10,{active:o(16,10),inventory:o(1<<16,10),weapons:[w(2,o(16,10),o(4,10))]}),
 {kind:'identity',slot:1,time:11,connected:true,userId:3},
 snapshot(12,{active:o(16,12),inventory:o(1<<16,12),weapons:[w(2,o(16,12),o(4,12)),w(3,o(16,12),o(2,12))]}), // ambiguous IDs
 {kind:'roundOutcome',time:13,result:'RESTART'}
]);
const at=(t,s=1)=>equipmentAt(timeline.at(t),s);
assert.equal(at(.5).clip,null);assert.equal(at(.5).inventory,null);
assert.equal(at(1).clip,12);assert.equal(at(1).activeSource,'clientdata_t');assert.equal(at(1).clipSource,'weapon_data_t');assert.deepEqual(at(1.5).inventory,['usp','knife']);
assert.equal(at(2).clipSource,'CurWeapon');assert.equal(at(2).ammo,24);assert.equal(at(3).clip,10);assert.equal(at(3).clipSource,'CurWeapon');assert.equal(at(3).reloading,true);
assert.equal(at(4).clip,9);assert.equal(at(4).reloading,false);assert.equal(at(4).clipSource,'weapon_data_t');assert.equal(at(5).clip,10);assert.equal(at(5).clipSource,'CurWeapon');
assert.equal(at(6).weaponId,29);assert.equal(at(6).clip,null);assert.equal(at(6).clipSource,'weapon_data_t');assert.equal(at(6).ammo,null);assert.equal(at(7).weaponId,0);assert.deepEqual(at(7).inventory,[]);assert.equal(at(7).clip,null);
assert.equal(at(8).clip,5);assert.equal(at(9).clip,null);assert.equal(at(9).inventory,null);assert.equal(at(10).clip,4);assert.equal(at(11).clip,null);assert.equal(at(12).clip,null);assert.equal(at(13).clip,null);assert.equal(at(13).inventory,null);
assert.equal(at(4,2).clip,null);assert.equal(at(4,2).inventory,null);
// Checkpoint rewind with more than 256 non-equipment events and a base-derived
// clip update. Repeated seeks must not mutate nested equipment maps.
const large=new HudTimeline([...timeline.events,...Array.from({length:600},(_,i)=>({kind:'ping',slot:2,time:0.02*i,ping:50,loss:0}))]);const baseline=equipmentAt(large.at(4),1);for(let i=0;i<30;i++){large.at(13);large.at(.2);assert.deepEqual(equipmentAt(large.at(4),1),baseline);}
console.log('PASS local equipment source precedence, reset, invalidated base, exact ID, no other recipient and seek checkpoints');
