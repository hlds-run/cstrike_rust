import {Replay,initSync} from "../../src/browser/playback/pkg/cstrike_web.js";
import fs from "node:fs";
import assert from "node:assert/strict";
import {recordedModelAngles} from "../../src/browser/review/replay-aim-history.js";
import {summarizeAimSamples} from "../../src/browser/review/replay-aim-telemetry.js";
const {REPLAY_POV,REPLAY_DEM,REPLAY_POV_TIME="4974.084863281316",REPLAY_HLTV_TIME="91.51322479248046"}=process.env;
assert.ok(REPLAY_POV&&REPLAY_DEM);
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
for(const [file,t,slot,recorded] of [[REPLAY_POV,+REPLAY_POV_TIME,13,true],[REPLAY_DEM,+REPLAY_HLTV_TIME,5,false]]){
  const replay=new Replay(fs.readFileSync(file));
  while(!replay.step(256)){}
  const capture=at=>{
    const frame=JSON.parse(replay.frame(at)),m=frame.players.find(p=>p.slot===slot);
    const camera={firstPersonPlayer:slot,recorded,angles:recorded?frame.pov.angles:recordedModelAngles(m.angles),fov:90};
    frame.aimHistory={slot,...JSON.parse(replay.aim_history(frame.time,1500,slot))};
    const data=summarizeAimSamples(frame,camera,slot);
    return {frame,data};
  };
  const {frame,data}=capture(t);
  assert.equal(data.source,recorded?"recordedRefdef":"recordedModelPose");
  assert.ok(data.samples.length>2);
  assert.ok(data.samples.length<=frame.aimHistory.storedCount);
  let previous=-Infinity;
  for(const sample of data.samples){
    assert.ok(sample.time>previous&&sample.time<=frame.time);
    assert.ok(frame.aimHistory.rows.some(r=>r.time===sample.time),"No invented timestamp");
    if(sample.angularSpeed!==null)assert.ok(Number.isFinite(sample.angularSpeed)&&sample.angularSpeed>=0&&sample.intervalMs>0);
    previous=sample.time;
  }
  capture(t+.7);
  assert.deepEqual(capture(t).data,data);
  console.log(recorded?"POV":"HLTV",{sampleCount:data.samples.length,storedCount:data.storedCount,span:data.span,peak:data.peak,average:data.average});
  replay.free();
}
console.log("PASS actual POV and HLTV angle receipts, native timestamps only, deterministic rewind");
