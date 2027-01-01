import {Replay,initSync} from '../../src/browser/playback/pkg/cstrike_web.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {movementTelemetryState} from '../../src/browser/movement/replay-movement.js';
const {REPLAY_POV,REPLAY_DEM,REPLAY_POV_TIME='4974.084863281316',REPLAY_HLTV_TIME='178.7'}=process.env;
assert.ok(REPLAY_POV&&REPLAY_DEM);
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
for(const [file,t,slot,recorded] of [[REPLAY_POV,+REPLAY_POV_TIME,13,true],[REPLAY_DEM,+REPLAY_HLTV_TIME,5,false]]){
 const replay=new Replay(fs.readFileSync(file));while(!replay.step(256)){};
 const meta=JSON.parse(replay.metadata()),frame=JSON.parse(replay.frame(t));
 assert.equal(meta.hltv,!recorded);
 let before=performance.now();
 const h=JSON.parse(replay.movement_history(t,2000,slot)),cold=performance.now()-before;
 assert.ok(h.rows.length>3&&h.rows.length<=320);assert.ok(h.rows.every(r=>r.time>=t-2&&r.time<=t));
 frame.movementHistory={slot,...h};
 const p=recorded?{slot,pov:true,name:'Recorded POV',solid:2}:frame.players.find(p=>p.slot===slot);
 assert.ok(p,"observed player unavailable in fixture");
 const v=movementTelemetryState(meta,frame,p);
 assert.equal(v.source,recorded?'recorded':'derived');
 assert.ok(Number.isFinite(v.speed));
 assert.ok(v.continuousCount>1);
 if(recorded){
  assert.equal(typeof v.ground,'boolean');
  const current=h.rows.at(-1).sample;
  assert.equal(v.ground,current.ground);
  assert.equal(v.speed,Math.hypot(current.velocity[0],current.velocity[1]));
  assert.equal(v.duck,Boolean(current.buttons&4));
  assert.equal(v.jump,Boolean(current.buttons&2));
 }else{
  assert.equal(v.ground,null);assert.equal(v.currentFog,null);
  assert.equal(v.duck,null);assert.equal(v.jump,null);
 }
 const ms=[];
 for(let i=1;i<=30;i++){
  const now=t+i/60;before=performance.now();replay.movement_history(now,2000,slot);ms.push(performance.now()-before);
 }
 assert.deepEqual(JSON.parse(replay.movement_history(t,2000,slot)),h,'seek must reproduce exact bounded stored-history receipt');
 console.log(recorded?'POV':'HLTV',{slot,t,stored:h.storedCount,continuous:v.continuousCount,speed:v.speed,ground:v.ground,currentFog:v.currentFog,lastFog:v.lastFog,duckPresses:v.duckPresses,coldMs:cold,medianMs:ms.sort((a,b)=>a-b)[15]});
 replay.free();
}
