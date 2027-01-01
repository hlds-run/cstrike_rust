import assert from "node:assert/strict";
import {HudTimeline,roundEventSummary,buildBombTimeline,replayTimelineSegments} from "../../src/browser/hud/replay-hud.js";
import fs from "node:fs";import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const e=(time,kind,fields={})=>({time,kind,...fields});
const events=[e(0,"score",{team:"CT",score:5}),e(0,"score",{team:"TERRORIST",score:5}),e(0,"team",{slot:1,team:"CT"}),e(0,"team",{slot:2,team:"TERRORIST"}),e(3,"death",{killer:1,victim:2,killerName:"Alpha",victimName:"Bravo",weapon:"ak47",headshot:true}),e(5,"bombDrop",{origin:[0,0,0],planted:true}),e(9,"death",{killer:2,victim:1,killerName:"Bravo",victimName:"Alpha",weapon:"knife"}),e(10,"roundOutcome",{result:"TERRORIST",token:"#Target_Bombed"}),e(10,"score",{team:"TERRORIST",score:6}),e(10,"death",{killer:1,victim:2,killerName:"Alpha",victimName:"Bravo",weapon:"m4a1"}),e(15,"death",{killer:2,victim:1,killerName:"Bravo",victimName:"Alpha",weapon:"awp"})];
const h=new HudTimeline(events),round={start:0,end:10,number:11,result:"TERRORIST",reason:"bomb-exploded"},idx={phases:[{time:5,end:10.1,kind:"exploded"}],actions:[{kind:"defuse",start:8,end:9,confirmed:false,slot:1}]};
const before=h.at(3),indexBefore=h.index;
const s=roundEventSummary(h,round,idx,true);
assert.deepEqual(s.scores,{ct:5,t:5});assert.equal(s.kills,3);
assert.deepEqual(s.rows.map(x=>x.kind),["kill","plant","defuse-attempt","kill","kill","exploded"]);
assert.equal(s.rows[0].killerTeam,"CT");assert.equal(s.rows[0].headshot,true);
const next=roundEventSummary(h,{start:10,end:20,number:12},idx);assert.equal(next.kills,1);assert.deepEqual(next.scores,{ct:5,t:6});assert.equal(next.rows[0].time,15);
assert.equal(h.index,indexBefore);assert.deepEqual(h.at(3),before);
console.log("PASS round score, exact boundary, historical teams, bomb attribution and immutable playback cursor");
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
for(const f of process.argv.slice(2)){const r=new Replay(fs.readFileSync(f));while(!r.step(1024)){};const m=JSON.parse(r.metadata()),events=JSON.parse(r.events()),raw=JSON.parse(r.sound_events()),h=new HudTimeline(events),idx=buildBombTimeline(h,raw),rounds=replayTimelineSegments(h,m.start,m.end),summaries=rounds.map((x,i)=>roundEventSummary(h,x,idx,i===0));const kills=summaries.flatMap(x=>x.rows.filter(r=>r.kind==="kill"));assert(kills.length>50);assert.equal(kills.length,new Set(kills.map(x=>JSON.stringify([x.time,x.killer,x.victim,x.weapon]))).size);assert(summaries.some(s=>s.rows.some(e=>e.kind==="plant")));const sample=summaries.find(s=>s.round.number>=2&&s.scores.ct!==null&&s.rows.length>=4);assert(sample);console.log("PASS actual",f,"rounds",rounds.length,"kills",kills.length,"score-known",summaries.filter(s=>s.scores.ct!==null).length,"example",JSON.stringify(sample));r.free();}
