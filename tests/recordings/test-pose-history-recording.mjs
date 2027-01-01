import {Replay,initSync} from '../../src/browser/playback/pkg/cstrike_web.js';import fs from 'node:fs';import assert from 'node:assert/strict';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const {REPLAY_DEM,REPLAY_POV,REPLAY_HLTV_TIME='91.51322479248046',REPLAY_POV_TIME='4974.084863281316'}=process.env;assert(REPLAY_DEM&&REPLAY_POV,'Set REPLAY_DEM and REPLAY_POV to the recorded fixtures');
for(const [file,t,slot,source] of [[REPLAY_DEM,+REPLAY_HLTV_TIME,5,'recordedEntityOrigin'],[REPLAY_POV,+REPLAY_POV_TIME,13,'recordedSimulationOrigin']]){
 const replay=new Replay(fs.readFileSync(file));while(!replay.step(256)){};const frame=JSON.parse(replay.frame(t));const start=performance.now();const h=JSON.parse(replay.pose_history(t,1500,slot));const elapsed=performance.now()-start;
 assert.equal(h.slot,slot);assert.equal(h.source,source);assert(h.rows.length>3&&h.rows.length<=32);assert(h.rows.every(r=>r.time>=t-1.501&&r.time<=t));
 assert(h.rows.every(r=>source==='recordedEntityOrigin'?r.pose?.angles?.length===3:r.pose===null));
 for(let i=0;i<50;i++)replay.pose_history(t+i/60,1500,slot);
 assert.deepEqual(JSON.parse(replay.pose_history(t,1500,slot)),h);
 console.log(source,{rows:h.rows.length,first:h.rows[0].time,last:h.rows.at(-1).time,ms:elapsed,payload:JSON.stringify(h).length});replay.free();
}
