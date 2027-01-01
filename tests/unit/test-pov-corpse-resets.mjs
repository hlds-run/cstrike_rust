import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const file=process.argv[2];assert(file,'Usage: node test-pov-corpse-resets.mjs <POV demo> [HLTV demo]');
const raw=fs.readFileSync(file), original=Buffer.from('events/decal_reset.sc'), absent=Buffer.from('events/decal_omitx.sc');
assert.equal(original.length,absent.length);
const offset=raw.indexOf(original);assert(offset>=0&&raw.indexOf(original,offset+1)<0,'expected one stable event registration');
const copy=Buffer.from(raw);absent.copy(copy,offset); // Test-only missing-script fixture; original recording untouched.
const decode=bytes=>{const d=new Replay(bytes);while(!d.step(1024)){}return d;};
const a=decode(raw),b=decode(copy);
try{
 const m=JSON.parse(a.metadata()),effects=JSON.parse(a.effect_events()),fallback=JSON.parse(b.effect_events());
 assert.equal(m.hltv,false);
 const resets=effects.filter(e=>e.kind==='decalReset').map(e=>e.time),replacement=fallback.filter(e=>e.kind==='corpseReset');
 assert(resets.length>1);assert.equal(fallback.filter(e=>e.kind==='decalReset').length,0);
 const corpseReceipts=e=>e.filter(e=>e.kind==='corpse');assert.deepEqual(corpseReceipts(effects),corpseReceipts(fallback),'source corpse receipts unchanged');
 for(const t of resets){
  assert(replacement.some(x=>x.time===t),'fallback reset must match exact recorded round boundary '+t);
  const before=JSON.parse(a.frame(t-.001)).corpses;
  if(!before.length)continue;
  assert.deepEqual(JSON.parse(b.frame(t-.001)).corpses,before,'before round start');
  assert.equal(JSON.parse(a.frame(t)).corpses.length,0,'native boundary');
  assert.equal(JSON.parse(b.frame(t)).corpses.length,0,'fallback at exact boundary');
  assert.equal(JSON.parse(b.frame(t+.01)).corpses.length,0,'after boundary');
  assert.deepEqual(JSON.parse(b.frame(t-.001)).corpses,before,'rewind restores exact previous round');
  console.log('PASS real POV missing-script regression',t,'previous corpses',before.length,'cleared, rewind restored',replacement.find(x=>x.time===t).source);
 }
 assert.equal(replacement.filter(e=>resets.includes(e.time)).length,resets.length);
 if(process.env.OUTPUT_MISSING_SCRIPT)fs.writeFileSync(process.env.OUTPUT_MISSING_SCRIPT,copy);
}finally{a.free();b.free();}
if(process.argv[3]){
 const d=decode(fs.readFileSync(process.argv[3]));try{
  const effects=JSON.parse(d.effect_events());assert(JSON.parse(d.metadata()).hltv);assert.equal(effects.filter(e=>e.kind==='corpseReset').length,0,'HLTV fallback forbidden');
  const resets=effects.filter(e=>e.kind==='decalReset');let checked=0;for(const e of resets){if(!JSON.parse(d.frame(e.time-.001)).corpses.length)continue;assert.equal(JSON.parse(d.frame(e.time)).corpses.length,0);checked++;}
  console.log('PASS HLTV native reset parity',checked,'round boundaries with prior corpses');
 }finally{d.free();}
}
