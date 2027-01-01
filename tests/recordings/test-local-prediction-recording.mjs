import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
for(const path of process.argv.slice(2)){
 const bytes=fs.readFileSync(path),r=new Replay(bytes);while(!r.step(256)){};const meta=JSON.parse(r.metadata()),rows=JSON.parse(r.local_predicted_events()),events=JSON.parse(r.client_events()).filter(e=>e.source==='recordedLocalPrediction'),sounds=JSON.parse(r.sound_events()).filter(e=>e.eventProvenance==='recordedLocalPrediction');
 const count=meta.hltv?0:path.includes('kz')?9:10;assert.equal(rows.length,count);assert.equal(events.length,count);assert.equal(sounds.length,count);
 if(count){
  const file=JSON.parse(r.protocol_occurrences('Demo record','6',0));assert.equal(file.count,count);
  for(const [i,row] of rows.entries()){
   assert.equal(row.slot,meta.localSlot);assert.equal(row.arguments.entity,meta.localSlot);assert.equal(row.fileMatches,1);assert.equal(row.script,'events/usp.sc');assert.equal(row.eventIndex,12);assert.equal(row.delay,0);assert.equal(row.scheduledEventTime,row.frameTime);
   const offset=row.file.fileOffset;assert.equal(bytes[offset],6);assert.equal(bytes.readFloatLE(offset+1),row.file.fileTime);assert.equal(bytes.readInt32LE(offset+5),row.file.fileFrame);assert.equal(bytes.readInt32LE(offset+9),row.flags);assert.equal(bytes.readInt32LE(offset+13),row.eventIndex);assert.equal(row.file.fileOffset,file.details[i].records[0].fields.fileOffset);
   assert.equal(events[i].time,row.frameTime);assert.equal(events[i].script,row.script);assert.equal(sounds[i].time,row.frameTime);assert.equal(sounds[i].path,'sound/weapons/usp_unsil-1.wav');assert.equal(sounds[i].source,'clientEvent');assert.equal(sounds[i].entity,row.slot);
  }
  assert.notEqual(rows[0].file.fileTime,rows[0].frameTime,'file clock is not playback clock');
  if(!path.includes('kz'))assert(rows[1].frameTime-rows[0].frameTime<.02,'distinct close event commands must survive');
 }
 console.log('PASS actual local prediction file receipts, frame association and derived cues',path,count);r.free();
}
