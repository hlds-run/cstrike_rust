import assert from "node:assert/strict";
import {HudTimeline,assignObserverKeys,progressAt,equipmentAt,decodeScopeSprite} from "../../src/browser/hud/replay-hud.js";
import fs from "node:fs";
const rows=Array.from({length:10},(_,i)=>({slot:[3,4,8,11,13,5,6,7,9,10][i],team:i<5?"CT":"TERRORIST"}));
const keys=assignObserverKeys(rows);
assert.deepEqual([...keys.entries()],[["1",3],["2",4],["3",8],["4",11],["5",13],["6",5],["7",6],["8",7],["9",9],["0",10]]);
const timeline=new HudTimeline([
 {time:0,kind:"identity",slot:3,userId:1,connected:true},
 {time:0,kind:"team",slot:3,team:"CT"},
 {time:1,kind:"account",slot:3,money:1450},
 {time:1,kind:"armor",slot:3,armor:76},
 {time:1,kind:"activeWeapon",slot:3,weaponId:18,clip:7},
 {time:1,kind:"ammo",slot:3,type:1,count:19},
 {time:2,kind:"progress",slot:3,seconds:10,percent:20},
 {time:4,kind:"death",victim:3,killer:4},
 {time:15,kind:"identity",slot:3,userId:0,connected:false},
 {time:17,kind:"identity",slot:3,userId:2,connected:true},
 {time:18,kind:"team",slot:3,team:"TERRORIST"},
 {time:19,kind:"progress",slot:null,seconds:3,percent:0},
 {time:20,kind:"progress",slot:3,seconds:3,percent:0},
 {time:21,kind:"progress",slot:3,seconds:0,percent:0},
]);
let s=timeline.at(3);
{const q=equipmentAt(s,3);assert.deepEqual({armor:q.armor,clip:q.clip,ammo:q.ammo},{armor:76,clip:7,ammo:19});assert.equal(q.clipSource,"CurWeapon");assert.equal(q.ammoSource,"AmmoX");}
assert.equal(progressAt(s,3,3).fraction,.3);
assert.equal(progressAt(timeline.at(11),3,11),null,"Death must clear progress even after feed expiry");
s=timeline.at(18.5);assert.equal(s.teams[3],"TERRORIST");assert.equal(s.accounts[3],undefined);assert.equal(equipmentAt(s,3).clip,null);
assert.equal(progressAt(timeline.at(19.5),3,19.5),null,"Untargeted HLTV event must not be assigned");
assert.ok(progressAt(timeline.at(20.5),3,20.5));
assert.equal(progressAt(timeline.at(21),3,21),null);
assert.equal(progressAt(timeline.at(3),3,3).fraction,.3,"Seek must reconstruct preceding state");
if(process.env.REPLAY_SCOPE){
 const p=fs.readFileSync(process.env.REPLAY_SCOPE),s=decodeScopeSprite(p.buffer.slice(p.byteOffset,p.byteOffset+p.byteLength));
 assert.equal(s.width,256);assert.equal(s.height,256);
 assert.ok(s.rgba.some((v,i)=>i%4===3&&v===0));assert.ok(s.rgba.some((v,i)=>i%4===3&&v===255));
 assert.throws(()=>decodeScopeSprite(new ArrayBuffer(16)));
}
console.log("PASS observer numeric slots, identity/reconnect, local equipment/progress, deterministic seek, scope asset");
