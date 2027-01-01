import {Replay,initSync} from '../../src/browser/playback/pkg/cstrike_web.js';import fs from 'node:fs';import assert from 'node:assert/strict';import {aimHistoryPoints,recordedModelAngles} from '../../src/browser/review/replay-aim-history.js';
const {REPLAY_POV,REPLAY_DEM,REPLAY_POV_TIME='4974.084863281316',REPLAY_HLTV_TIME='91.51322479248046'}=process.env;assert.ok(REPLAY_POV&&REPLAY_DEM);initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
for(const [file,t,slot,recorded] of [[REPLAY_POV,+REPLAY_POV_TIME,13,true],[REPLAY_DEM,+REPLAY_HLTV_TIME,5,false]]){
 const replay=new Replay(fs.readFileSync(file));while(!replay.step(256)){};const frame=JSON.parse(replay.frame(t)),m=frame.players.find(p=>p.slot===slot),camera={firstPersonPlayer:slot,recorded,angles:recorded?frame.pov.angles:recordedModelAngles(m.angles),fov:90};
 let start=performance.now();const history=JSON.parse(replay.aim_history(t,1500,slot)),cold=performance.now()-start;
 assert.equal(history.sampled,false);assert.equal(history.rows.length,history.storedCount);assert.ok(history.rows.length>=3&&history.rows.length<=320);assert.ok(history.rows.every(r=>r.time>=t-1.5&&r.time<=t));
 frame.aimHistory={slot,...history};const trajectory=aimHistoryPoints(frame,camera,slot,1500);assert.equal(trajectory.source,recorded?'recordedRefdef':'recordedModelPose');assert.ok(trajectory.points.length>2);
 const times=[];let total=0;for(let i=0;i<120;i++){start=performance.now();const json=replay.aim_history(t+i/60,1500,slot);times.push(performance.now()-start);total+=json.length;}
 assert.deepEqual(JSON.parse(replay.aim_history(t,1500,slot)),history,'rewind must return identical raw history');
 console.log(recorded?'POV':'HLTV',{exactStored:history.storedCount,continuousPoints:trajectory.points.length,coldMs:cold,medianMs:times.sort((a,b)=>a-b)[60],meanPayloadBytes:total/120});replay.free();
}
