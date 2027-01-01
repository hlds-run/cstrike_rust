import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import fs from "node:fs";
import assert from "node:assert/strict";
const {REPLAY_DEM,REPLAY_BSP,REPLAY_ASSETS}=process.env;
assert(REPLAY_DEM&&REPLAY_BSP);
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const replay=new Replay(fs.readFileSync(REPLAY_DEM));while(!replay.step(256)){}
const summary=JSON.parse(replay.prepare_surface_marks(fs.readFileSync(REPLAY_BSP)));
assert(summary.available&&summary.count>0);
const samples=[120,160,180,200,600,1158,1500,2500];
let n=0;
const recorded=JSON.parse(replay.effect_events());
const resets=recorded.filter(e=>e.kind==="decalReset").map(e=>e.time);
for(const t of samples){
  const f=JSON.parse(replay.frame(t));
  assert(f.estimatedDecals.length<=256);
  const reset=resets.filter(v=>v<=t).at(-1)??-Infinity;
  assert(f.estimatedDecals.every(e=>e.time<=t&&e.time>reset&&e.estimated&&e.source==="recordedClientEventProjection"));
  assert(f.decals.every(e=>!e.estimated));
  replay.frame(t-1);
  assert.deepEqual(JSON.parse(replay.frame(t)).estimatedDecals,f.estimatedDecals);
  n+=f.estimatedDecals.length;
}
assert(n>0);
if(REPLAY_ASSETS){
  const mismatch=JSON.parse(replay.prepare_surface_marks(fs.readFileSync(REPLAY_ASSETS+"/maps/de_train.bsp")));
  assert(!mismatch.available&&mismatch.count===0);
  assert.deepEqual(JSON.parse(replay.frame(1500)).estimatedDecals,[]);
}
console.log("PASS checksum-gated estimated static surface marks",summary,"active samples",n);
replay.free();
