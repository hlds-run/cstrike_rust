import fs from 'node:fs'; import assert from 'node:assert/strict'; import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js'; import {DirectorTimeline} from '../../src/browser/playback/replay-director.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){}
const ev=JSON.parse(r.director_events()),d=new DirectorTimeline(ev);
const counts=Object.fromEntries([...new Set(ev.map(x=>x.kind))].map(k=>[k,ev.filter(x=>x.kind===k).length]));
assert.deepEqual(counts,{START:1,STATUS:186,MESSAGE:769,TIMESCALE:63,EVENT:573});
assert(ev.filter(e=>e.kind==="MESSAGE").every(e=>e.excluded&&Object.keys(e).sort().join(",")==="excluded,kind,source,time"));
for(const [t,slot] of [[90.25,6],[94.2,5],[104.25,10],[128.2,7]]){
 const snapshot=JSON.parse(r.frame(t));assert.equal(d.playerAt(t,snapshot.players),slot);
}
assert.equal(d.at(90.25).spectators,7075);assert.equal(d.at(128.2).scale,.5);assert.equal(d.at(129.8).scale,1);
assert.deepEqual(d.at(94.2),d.at(94.2));
const rows=JSON.parse(r.protocol_inventory()).filter(e=>e.group==="Director");assert.equal(rows.length,5);
const event=rows.find(e=>e.name==="EVENT");assert.equal(event.count,573);assert.equal(event.coverage,"Partial");
const occ=JSON.parse(r.protocol_occurrences("Director",event.id,0));assert.equal(occ.count,573);assert.equal(occ.times.length,100);
console.log("PASS actual director records, excluded content, seek-stable primary, status/timescale and inventory",counts);r.free();
