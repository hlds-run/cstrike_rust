import fs from "node:fs";
import assert from "node:assert/strict";
import {initSync,Replay,map_geometry_with_samples} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline,eventIndex} from "../../src/browser/hud/replay-hud.js";
import {createWorldVisibility,collectVisibilitySamples,summarizeVisibility} from "../../src/browser/review/replay-visibility-history.js";
const {REPLAY_DEM,REPLAY_BSP}=process.env;assert(REPLAY_DEM&&REPLAY_BSP);
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const replay=new Replay(fs.readFileSync(REPLAY_DEM));while(!replay.step(256)){}
const meta=JSON.parse(replay.metadata()),map=fs.readFileSync(REPLAY_BSP),world=createWorldVisibility(map);
const actual=JSON.parse(map_geometry_with_samples(map,"[]",meta.mapCrc||0)).mapCrc;
const timeline=new HudTimeline(JSON.parse(replay.events())),shots=eventIndex(JSON.parse(replay.client_events()));
let n=0,clear=0,blocked=0,missing=0;
for(const time of [91.51322479248046,109.31322479248047,178.7,210.7,285.9]){
 const slot=5,rows=collectVisibilitySamples(replay,{time,start:meta.start,slot});
 assert(rows.length>0&&rows.length<=31);
 assert.deepEqual(collectVisibilitySamples(replay,{time,start:meta.start,slot}),rows);
 const r=summarizeVisibility(rows,{world,slot,stateAt:t=>timeline.peek(t),shots:shots.get(slot)||[],start:meta.start,time});
 if(!r.available){console.log(time,r.reason);continue;}
 for(const p of r.results)for(const s of p.samples){n++;if(["cone","clear"].includes(s.state))clear++;else if(s.state==="blocked")blocked++;else if(s.state==="missing")missing++;}
 console.log(time,r.sampleTimes.length,r.results.map(p=>[p.name,p.latest,p.firstCone]));
}
assert(n>0&&blocked>0&&clear>0&&actual===meta.mapCrc);
console.log("PASS actual DEM bounded deterministic sample decoding, static BSP trace evidence",{samples:n,clear,blocked,missing,demoCrc:meta.mapCrc,actualMapCrc:actual,checksumMatches:meta.mapCrc===actual});
replay.free();
