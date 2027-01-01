import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
function rawRecords(b){
 const offset=b.readInt32LE(540),sections=b.readInt32LE(offset),records=new Map();let trailing=0;
 for(let section=0;section<sections;section++){
  const entry=offset+4+92*section,start=b.readInt32LE(entry+84),end=start+b.readInt32LE(entry+88);let at=start;
  while(at<end){const id=b[at],time=b.readFloatLE(at+1),frame=b.readInt32LE(at+5),p=at+9;
   const size=id===0||id===1?468+b.readInt32LE(p+464):id===8?24+b.readInt32LE(p+4):id===9?4+b.readInt32LE(p):({2:0,3:64,4:32,5:0,6:84,7:8})[id];
   assert(Number.isInteger(size)&&size>=0&&p+size<=end);let rows=records.get(id);if(!rows)records.set(id,rows=[]);rows.push({at,time,frame,section,size,p});at=p+size;
   if(id===5){trailing+=end-at;break;}
  }
 }return {records,trailing,sections};
}
for(const file of process.argv.slice(2)){
 const bytes=fs.readFileSync(file),raw=rawRecords(bytes),r=new Replay(bytes);while(!r.step(256)){}
 const info=JSON.parse(r.metadata()).demoContainer,rows=JSON.parse(r.protocol_inventory()).filter(e=>e.group==='Demo record');assert(info.complete);assert.equal(info.trailingBytesAfterTerminator,raw.trailing);assert.equal(info.sections,raw.sections);assert.equal(info.framedRecords,[...raw.records.values()].reduce((n,x)=>n+x.length,0));assert.equal(rows.length,raw.records.size);
 let checked=0;
 for(const row of rows){const id=Number(row.id),expected=raw.records.get(id);assert.equal(row.count,expected.length);assert.equal(row.indexed,expected.length);
  for(let offset=0;offset<row.indexed;offset+=100){const page=JSON.parse(r.protocol_occurrences(row.group,row.id,offset));assert.equal(page.offset,offset);assert.equal(page.indexed,row.indexed);
    for(let i=0;i<page.times.length;i++){const source=expected[offset+i],f=page.details[i].records[0].fields;assert.equal(page.times[i],source.time);assert.equal(f.fileTime,source.time);assert.equal(f.fileFrame,source.frame);assert.equal(f.directoryEntry,source.section);assert.equal(f.fileOffset,source.at);assert.equal(f.payloadBytes,source.size);assert.equal(page.details[i].match,'indexedOccurrence');
      if(id===0||id===1){assert.equal(f.incomingSequence,bytes.readInt32LE(source.p+436));assert.equal(f.networkPayloadBytes,bytes.readInt32LE(source.p+464));assert.deepEqual(f.viewAngles,[0,1,2].map(j=>bytes.readFloatLE(source.p+16+j*4)));}
      if(id===4)assert.equal(f.fov,bytes.readFloatLE(source.p+28));
      if(id===6)assert.equal(f.eventIndex,bytes.readInt32LE(source.p+4));
      if(id===7){assert.equal(f.animation,bytes.readInt32LE(source.p));assert.equal(f.body,bytes.readInt32LE(source.p+4));}
      if(id===8){assert(f.resourceExcluded);assert.equal(f.channel,bytes.readInt32LE(source.p));assert.equal(f.pitch,bytes.readInt32LE(source.p+source.size-4));assert(!('sample' in f));}
      if(id===3){assert(f.commandExcluded);assert(!('command' in f));}
      if(id===9){assert(f.bufferExcluded);assert.equal(f.bufferBytes,bytes.readInt32LE(source.p));assert(!('buffer' in f));}
      checked++;
    }
  }
 }assert.equal(checked,info.indexedRecords);console.log('PASS independently compared every indexed file record',file,info);r.free();
}
