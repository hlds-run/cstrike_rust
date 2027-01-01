import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import fs from "node:fs";
import assert from "node:assert/strict";
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const replay=new Replay(fs.readFileSync(process.argv[2]||""));
while(!replay.step(256)){}
const meta=JSON.parse(replay.metadata()),rows=JSON.parse(replay.protocol_inventory());
assert(rows.length>10);
assert(rows.some(r=>r.group==="Service"&&r.name==="svc_packetentities"));
assert(rows.some(r=>r.group==="User"&&r.name==="RoundTime")||!meta.hltv);
assert(rows.every(r=>r.count>=r.indexed&&r.count>0&&(r.first===null&&r.last===null||r.first<=r.last)));
assert(rows.every(r=>["Partial","Counted","Excluded"].includes(r.coverage)));
for(const r of rows){
  const first=JSON.parse(replay.protocol_occurrences(r.group,r.id,0));
  const last=JSON.parse(replay.protocol_occurrences(r.group,r.id,Math.max(0,r.indexed-100)));
  assert.equal(first.indexed,r.indexed);assert.equal(first.count,r.count);assert.equal(first.times.length,Math.min(100,r.indexed));
  assert.equal(last.offset,Math.max(0,r.indexed-100));assert(first.times.every(t=>t>=r.first&&t<=r.last));
}
const groups=Object.fromEntries([...new Set(rows.map(r=>r.group))].map(group=>[group,{types:rows.filter(r=>r.group===group).length,count:rows.filter(r=>r.group===group).reduce((a,r)=>a+r.count,0)}]));
console.log(meta,groups);
console.log(rows.filter(r=>["DeathMsg","RoundTime","TE_SPARKS","TE_PLAYERDECAL","TE_WORLDDECAL","TE_BLOODSPRITE","Damage","SayText"].includes(r.name)));
if(meta.hltv){
  const events=JSON.parse(replay.events()),death=rows.find(r=>r.name==="DeathMsg");
  assert(death.count>=events.filter(e=>e.kind==="death").length);
  assert(rows.filter(r=>r.group==="Temp entity").reduce((n,r)=>n+r.count,0)<=rows.find(r=>r.name==="svc_temp_entity").count);
}
replay.free();
