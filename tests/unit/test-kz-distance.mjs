import fs from "node:fs";
import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {collectJumps,readMovementRange,kzDistanceEstimate,parseJumpHudReports,resolveJumpDistance} from "../../src/browser/movement/replay-jump-stats.js";
const a={origin:[0,0,36],eyeHeight:17},b={origin:[220,0,18],eyeHeight:12};
assert.equal(kzDistanceEstimate(a,b),252);assert.equal(kzDistanceEstimate(a,{...b,origin:[220,0,0]}),null);assert.equal(kzDistanceEstimate(a,{...b,eyeHeight:14}),null);
const hud=(time,format,kind="hud")=>({time,kind,source:"TE_TEXTMESSAGE",format});
const text="DCJ Distance: 256.779266\nMaxspeed: 312.014770 (18.946)\nPrestrafe: (267.3) (277.8) 293.067932\nStrafes: 8\nSync: 28%\nPrestrafe Sync: 84%";
const block="\tBlock -- 250\n\tJumpoff -- 5.588256\n\tLanding -- 0.944824";
const reports=parseJumpHudReports([hud(10,text),hud(10,block),hud(10,text,"chat"),hud(10,text)]);
assert.equal(reports.length,1);assert.equal(reports[0].block,250);assert.equal(reports[0].type,"Double CountJump");
const j={end:10,kzDistance:256.7778,centerDistance:224.7778,label:"Hop"};
assert.equal(resolveJumpDistance(j,reports).value,256.779266);
assert.equal(resolveJumpDistance(j,reports,9.999).source,"estimated");
assert.equal(resolveJumpDistance({...j,kzDistance:220},reports).source,"estimated","mismatched value cannot be attached");
assert.equal(resolveJumpDistance({...j,end:10.1},reports).source,"estimated","delayed unrelated report cannot be attached");
assert.equal(resolveJumpDistance({...j,kzDistance:null,end:10.1},reports).source,"travel");
assert.equal(parseJumpHudReports([hud(10,text),hud(10,block),hud(10,block.replace("250","251"))])[0].block,null);
assert.equal(resolveJumpDistance(j,[...reports,{...reports[0],distance:256.1}]).source,"estimated","ambiguous HUD summaries not chosen");
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
function read(path){
 const replay=new Replay(fs.readFileSync(path));while(!replay.step(512)){}
 const meta=JSON.parse(replay.metadata());replay.frame(meta.playbackStart??meta.start);
 const rows=readMovementRange(replay,meta.localSlot,meta.playbackStart??meta.start,meta.end);
 const reports=parseJumpHudReports(JSON.parse(replay.display_messages()));
 const jumps=collectJumps(rows);replay.free();return {meta,jumps,reports};
}
const {meta,jumps,reports:recorded}=read(process.env.REPLAY_DREWBIE);
assert.equal(meta.map,"drewbie_longjumps");
const matched=jumps.map(j=>({j,r:resolveJumpDistance(j,recorded)})).filter(x=>x.r.source==="recorded");
assert.equal(matched.length,11);
const dcj=matched.find(x=>x.r.block===250);
assert(dcj);assert.equal(dcj.r.label,"Double CountJump");assert.equal(dcj.r.value,256.779266);
assert(Math.abs(dcj.j.centerDistance-224.777803)<.001);assert(Math.abs(dcj.j.kzDistance-dcj.r.value)<.003);
const trace=dcj.j.trace,prep=trace.filter(p=>p.time<dcj.j.start);
assert(prep.length>=90 && dcj.j.start-dcj.j.prepStart<=1);
assert.equal(trace.at(-1).time,dcj.j.end);assert.equal(trace.at(-1).ground,true);
const duckStarts=prep.filter((p,i)=>p.duck&&i>0&&prep[i-1].duck===false);
assert(duckStarts.length>=2);
const contacts=prep.filter((p,i)=>i>0&&p.ground&&!prep[i-1].ground);
assert(contacts.length>=2);
console.log("DCJ recorded duck presses (ms before takeoff):",duckStarts.map(p=>Math.round((p.time-dcj.j.start)*1000)),"ground contacts:",contacts.map(p=>Math.round((p.time-dcj.j.start)*1000)));
const lj=matched.find(x=>x.r.block===248);assert(lj);assert.equal(lj.r.label,"LongJump");assert.equal(lj.r.value,251.913055);
assert(Math.max(...matched.map(x=>Math.abs(x.j.kzDistance-x.r.value)))<.02,"11 actual plugin distances corroborate +32 hull");
console.table(matched.map(x=>({elapsed:(x.j.end-meta.playbackStart).toFixed(3),type:x.r.label,center:x.j.centerDistance.toFixed(3),estimated:x.j.kzDistance.toFixed(3),hud:x.r.value.toFixed(3),block:x.r.block})));
if(process.env.REPLAY_KZ){
 const h=read(process.env.REPLAY_KZ);const drop=h.jumps.find(q=>Math.abs(q.end-711.670593)<.01);assert(drop);assert.equal(drop.kzDistance,null);assert.equal(resolveJumpDistance(drop,h.reports).source,"travel","early drop HUD cannot replace sampled landing");
}
console.log("PASS actual Drewbie 11 matching JumpStats distances/types, exact block 248/250, no invented block or false drop match");
