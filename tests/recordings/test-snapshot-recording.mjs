import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
// Independent, bounded file framing identifies original packet sequence numbers.
function originalPackets(b){
 const directory=b.readInt32LE(540),n=b.readInt32LE(directory),sequences=new Set();
 for(let section=0;section<n;section++){
  const entry=directory+4+92*section,start=b.readInt32LE(entry+84),end=start+b.readInt32LE(entry+88);let at=start;
  while(at<end){const id=b[at],p=at+9,size=id===0||id===1?468+b.readInt32LE(p+464):id===8?24+b.readInt32LE(p+4):id===9?4+b.readInt32LE(p):({2:0,3:64,4:32,5:0,6:84,7:8})[id];
   assert(Number.isInteger(size)&&size>=0&&p+size<=end);if(id===0||id===1)sequences.add(b.readUInt32LE(p+436));at=p+size;if(id===5)break;
  }
 }return sequences;
}
const values=(row)=>Object.fromEntries(row.fields.filter(f=>f.available).map(f=>[f.name,f.value]));
function headerKey(x){return [Math.fround(x.recordedPacketTime??x.time),x.entityCount,x.entityService??x.serviceId,x.deltaSequenceByte??''].join('|');}
for(const file of process.argv.slice(2)){
 const bytes=fs.readFileSync(file),raw=originalPackets(bytes),r=new Replay(bytes);while(!r.step(256)){}
 const meta=JSON.parse(r.metadata()),row=JSON.parse(r.protocol_inventory()).find(x=>x.group==='Entity snapshot');assert(row);assert.equal(row.count,meta.frames);assert.equal(row.indexed,row.count);
 const rawHeaders=new Map();for(const id of [40,41])for(const x of JSON.parse(r.protocol_service_metadata(id))){const k=headerKey(x);rawHeaders.set(k,(rawHeaders.get(k)||0)+1);}
 let checked=0,sourceValid=0,matched=0,adjusted=0;const frames=[];
 for(let offset=0;offset<row.indexed;offset+=100){const p=JSON.parse(r.protocol_occurrences(row.group,row.id,offset));assert.equal(p.offset,offset);assert.equal(p.count,row.count);assert.equal(p.indexed,row.indexed);assert(p.times.length<=100);
  for(const [i,d] of p.details.entries()){
    const h=d.records[0].fields;assert.equal(d.snapshotSequence,h.frameSequence);assert.equal(h.storedTime,p.times[i]);assert.equal(h.stateKind,'storedDecodedSnapshot');assert(raw.has(h.sourcePacketSequence));assert([40,41].includes(h.entityService));
    if(h.sourceDecodeValid)sourceValid++;
    if(h.hasRecordedPacketTime){const k=headerKey(h),n=rawHeaders.get(k)||0;if(n>0){rawHeaders.set(k,n-1);matched++;}else if(h.sourceDecodeValid)throw Error('Missing matching original entity service '+JSON.stringify(h));}
    if(h.recordedPacketTime!==h.storedTime)adjusted++;
    frames.push(h);checked++;
  }
 }assert.equal(checked,row.count);assert(sourceValid>0);assert(matched>sourceValid*0.9);
 const seqMap=new Map(frames.map(f=>[f.frameSequence,f]));for(const f of frames){if(f.deltaBaseFrame){const base=seqMap.get(f.deltaBaseFrame);if(base)assert.equal(base.sourcePacketSequence&255,f.deltaSequenceByte);}}
 // Inspect first, middle and last valid frame directly. Cross-check retained
 // origin/sequence values with the ordinary renderer sampled at the exact same time.
 let compared=0,entityChecked=0;
 for(const source of [frames.find(f=>f.sourceDecodeValid),frames.slice(Math.floor(frames.length/2)).find(f=>f.sourceDecodeValid),[...frames].reverse().find(f=>f.sourceDecodeValid)]){
   assert(source);const a=JSON.parse(r.snapshot_entities(source.frameSequence,0,''));assert(a.available,JSON.stringify(a));assert.equal(a.frameSequence,source.frameSequence);assert.equal(a.sourcePacketSequence,source.sourcePacketSequence);assert.equal(a.totalEntities,source.entityCount);assert.equal(a.filteredEntities,a.totalEntities);assert.equal(a.pageSize,16);
   const entities=[];for(let off=0;off<a.totalEntities;off+=a.pageSize){const page=JSON.parse(r.snapshot_entities(source.frameSequence,off,''));assert(page.available);assert.equal(page.offset,off);assert(page.entities.length<=16);for(const e of page.entities){assert(e.schemaAvailable);const schema=page.schemas[e.schema];assert(schema);assert.equal(e.fields.length,schema.indexedFields);assert(e.fields.every((f,i)=>f.index===schema.fields[i].index&&f.name===schema.fields[i].name));entities.push(e);entityChecked++;}}
   assert.equal(new Set(entities.map(e=>e.entityId)).size,entities.length);assert.equal(entities.length,a.totalEntities);
   const player=entities.find(e=>e.kind==='player');if(player){const one=JSON.parse(r.snapshot_entities(source.frameSequence,0,String(player.entityId)));assert.equal(one.filteredEntities,1);assert.deepEqual(one.entities[0],player);const onlyPlayers=JSON.parse(r.snapshot_entities(source.frameSequence,0,'player'));assert(onlyPlayers.entities.every(e=>e.kind==='player'));assert(!('health' in values(player))||one.schemas[player.schema].fields.some(f=>f.name==='health'));}
   const empty=JSON.parse(r.snapshot_entities(source.frameSequence,0,'999999'));assert.equal(empty.filteredEntities,0);assert.equal(empty.entities.length,0);
   const at=JSON.parse(r.snapshot_at(source.storedTime,0,''));assert(at.available);assert(at.storedTime<=source.storedTime);
   const render=JSON.parse(r.frame(source.storedTime));if(at.frameSequence===source.frameSequence&&render.sampleTime===source.storedTime){for(const p of render.players||[]){const e=entities.find(e=>e.entityId===p.slot);if(!e)continue;const v=values(e);for(let j=0;j<3;j++){if(v[`origin[${j}]`]!==undefined)assert(Math.abs(v[`origin[${j}]`]-p.origin[j])<0.0001);if(v[`angles[${j}]`]!==undefined)assert(Math.abs(v[`angles[${j}]`]-p.angles[j])<0.0001);}assert.equal(v.sequence,p.sequence);compared++;}}
 }
 assert.equal(JSON.parse(r.snapshot_entities(999999999,0,'')).available,false);assert.equal(JSON.parse(r.snapshot_at(Number.NaN,0,'')).available,false);
 console.log('PASS source packet provenance, schema-limited entity fields, stored clock and lazy paging',file,{frames:checked,sourceValid,matched,adjusted,entityChecked,renderPlayersCompared:compared});r.free();
}
