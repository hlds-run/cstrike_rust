import assert from 'node:assert/strict';
import {SoundEvidenceIndex,evidenceReceipt} from '../../src/browser/review/replay-sound-evidence.js';
const base={time:11,kind:'sound',serviceId:6,path:'sound/player/pl_step1.wav',channel:4,entity:2,origin:[100,200,30],pitch:100,attenuation:.8,volume:.5,flags:0,static:false};
const step=evidenceReceipt(base);assert.equal(step.group,'steps');assert.equal(step.reach,1250);assert.equal(step.source,'packet');assert.deepEqual(step.origin,base.origin);assert.notEqual(step.origin,base.origin);
const gun={...base,time:11.2,serviceId:undefined,source:'clientEvent',path:'sound/weapons/ak47-1.wav',attenuation:.4};
assert.equal(evidenceReceipt(gun).group,'weapons');assert.equal(evidenceReceipt(gun).source,'recordedScript');assert.equal(evidenceReceipt(gun).reach,2500);
const ambient={...base,time:11.4,serviceId:29,static:true,path:'sound/ambience/dog6.wav'};
assert.equal(evidenceReceipt(ambient).group,'other');assert.equal(evidenceReceipt(ambient).reach,null);
const he={...base,time:11.5,path:'sound/weapons/hegrenade-1.wav'};assert.equal(evidenceReceipt(he).group,'grenades');
for(const bad of [{estimated:true},{flags:32},{flags:64},{flags:128},{origin:[0,0,0]},{origin:[0,Infinity,0]},{volume:0},{attenuation:0},{path:'sound/radio/ct_fireinhole.wav'},{path:'sound/music/song.wav'},{serviceId:undefined,source:'recordedLocal'},{serviceId:undefined,source:'clientEvent',eventProvenance:'recordedLocalPrediction',path:'sound/weapons/ak47-1.wav'}])assert.equal(evidenceReceipt({...base,...bad}),null,JSON.stringify(bad));
const index=new SoundEvidenceIndex([ambient,base,gun,base,he]);
assert.equal(index.events.length,4);assert.equal(index.events[0].count,2);assert.equal(index.recent(10.9).total,0);
assert.equal(index.recent(11.25).rows[0].source,'recordedScript');
assert.equal(index.recent(11.5,5,'weapons').total,1);assert.equal(index.recent(11.5,5,'grenades').total,1);
assert.equal(index.recent(11.5,2,'steps').rows[0].count,2);assert.equal(index.recent(11.5,2,'steps',16,11.1).total,0);
assert.deepEqual(index.recent(11.5),index.recent(11.5));assert.equal(index.recent(13.6,2).total,0);
const dense=new SoundEvidenceIndex(Array.from({length:300},(_,i)=>({...base,time:11+i/2000,entity:i+1})));assert.equal(dense.recent(11.5).total,300);assert.equal(dense.recent(11.5).rows.length,16);
if(process.env.REPLAY_DEMO&&process.env.REPLAY_PKG){
 const fs=await import('node:fs'),{pathToFileURL}=await import('node:url');const pkg=process.env.REPLAY_PKG;
 const {initSync,Replay}=await import(pathToFileURL(pkg+'/cstrike_web.js'));initSync({module:fs.readFileSync(pkg+'/cstrike_web_bg.wasm')});
 for(const file of process.env.REPLAY_DEMO.split(':')){
  const r=new Replay(fs.readFileSync(file));while(!r.step(256)){}
  const sounds=JSON.parse(r.sound_events()),idx=new SoundEvidenceIndex(sounds);assert(idx.events.length>0);
  assert(idx.groups.steps.some(e=>e.source==='packet'));const gun=idx.groups.weapons.find(e=>e.source==='recordedScript');assert(gun);assert(idx.recent(gun.time,5,'weapons').rows.some(e=>e.id===gun.id));
  for(const event of idx.recent(gun.time).rows)assert(sounds.some(s=>s.time===event.time&&s.path===event.path&&s.origin.every((x,i)=>x===event.origin[i])));
  console.log(file.split('/').at(-1),idx.events.length,'spatial starts, groups',Object.fromEntries(Object.entries(idx.groups).map(([k,v])=>[k,v.length])));r.free();
 }
}
console.log('PASS sound evidence: source provenance, category filters, exact duplicates, no future records, cutoff labeling, bounded history')
