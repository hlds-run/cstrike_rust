import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
function packetBytes(b){const directory=b.readInt32LE(540),n=b.readInt32LE(directory),packets=new Map();
 for(let section=0;section<n;section++){const entry=directory+4+92*section,start=b.readInt32LE(entry+84),end=start+b.readInt32LE(entry+88);let at=start;
  while(at<end){const id=b[at],p=at+9,size=id===0||id===1?468+b.readInt32LE(p+464):id===8?24+b.readInt32LE(p+4):id===9?4+b.readInt32LE(p):({2:0,3:64,4:32,5:0,6:84,7:8})[id];assert(Number.isInteger(size)&&size>=0&&p+size<=end);
   if(id===0||id===1){const seq=b.readUInt32LE(p+436),data=b.subarray(p+468,p+size);let list=packets.get(seq);if(!list)packets.set(seq,list=[]);list.push(data);}
   at=p+size;if(id===5)break;
  }
 }return packets;
}
class Bits{constructor(data){this.data=data;this.bit=0;}read(n){assert(n>=0&&n<=32&&this.bit+n<=this.data.length*8,`bit overflow ${this.bit} + ${n} / ${this.data.length*8}`);let v=0;for(let i=0;i<n;i++){v+=((this.data[this.bit>>3]>>(this.bit&7))&1)*2**i;this.bit++;}return v;}peek(n){const p=this.bit,v=this.read(n);this.bit=p;return v;}signed(n){const sign=this.read(1),value=this.read(n-1);return sign?-value:value;}}
const f32=Math.fround;
function numericWireValue(reader,field,at){const bits=field.significantBits,pre=field.premultiply,scaled=pre<.9999||pre>1.0001;let v;
 const signed=field.signed,read=()=>signed?reader.signed(bits):reader.read(bits);
 if(field.type==='string'){while(reader.read(8)!==0){}return null;}
 if(field.type==='angle'){return f32(f32(reader.read(bits))*f32(360/f32(2**bits)));}
 if(field.type==='timewindow8')return f32(f32(at)-f32(reader.signed(8)/100));
 if(field.type==='timewindowBig'){v=f32(f32(f32(at)*pre)-f32(reader.signed(bits)));return scaled?f32(v/pre):v;}
 v=read();if(field.type==='float'){v=f32(v);return scaled?f32(v/pre):v;}
 if(field.type==='byte'){v=signed?(v<<24)>>24:v&255;if(scaled)v=Math.trunc(f32(f32(v)/pre));return signed?(v<<24)>>24:v&255;}
 if(field.type==='short'){v=signed?(v<<16)>>16:v&65535;if(scaled)v=Math.trunc(f32(f32(v)/pre));return signed?(v<<16)>>16:v&65535;}
 if(field.type==='integer'){if(scaled)v=Math.trunc(f32(f32(signed?v>>>0:v|0)/pre));return signed?v|0:v>>>0;}
 throw Error('Unsupported actual schema type '+field.type);
}
function readRows(r,seq){let first=JSON.parse(r.snapshot_wire(seq,0,''));if(!first.available)return {first,rows:[],schemas:{}};const rows=[...first.entities],schemas={...first.schemas};for(let at=first.pageSize;at<first.retainedPacketEntries;at+=first.pageSize){const next=JSON.parse(r.snapshot_wire(seq,at,''));assert.equal(next.offset,at);Object.assign(schemas,next.schemas);rows.push(...next.entities);}assert.equal(rows.length,first.retainedPacketEntries);return {first,rows,schemas};}
function baseIds(r,sequence){if(!sequence)return new Set();const first=JSON.parse(r.snapshot_entities(sequence,0,''));if(!first.available)return null;const ids=new Set(first.entities.map(e=>e.entityId));for(let at=first.pageSize;at<first.totalEntities;at+=first.pageSize)for(const e of JSON.parse(r.snapshot_entities(sequence,at,'')).entities)ids.add(e.entityId);return ids;}
function packetFor(packets,first){const offset=first.entityPayloadOffset,n=first.entityPayloadBytes;assert(Number.isInteger(offset)&&offset>0);assert(Number.isInteger(n)&&n>=4);const original=(packets.get(first.sourcePacketSequence)||[]).find(p=>p[offset-1]===first.entityService&&p.length>=offset+n&&p.readUInt16LE(offset)===first.entityCount&&(first.entityService!==41||p[offset+2]===first.deltaSequenceByte));assert(original,JSON.stringify(first));return original.subarray(offset,offset+n);}
function checkPacket(r,packets,seq,actions,states){const {first,rows,schemas}=readRows(r,seq);assert(first.available);assert(!first.packetTraceCapped);const payload=packetFor(packets,first),full=first.entityService===40,base=full?null:states?states.get(first.deltaBaseFrame):baseIds(r,first.deltaBaseFrame);const reconstructed=full?new Set():base?new Set(base):null;const bits=new Bits(payload);assert.equal(bits.read(16),first.entityCount);if(!full)assert.equal(bits.read(8),first.deltaSequenceByte);
 let num=0,entries=0,values=0;
 while(bits.peek(16)!==0){const e=rows[entries];assert(e,'missing traced entity');let remove=false,custom=false,inst=null,off=null;
  if(full){if(bits.read(1))num++;else if(bits.read(1))num=bits.read(11);else num+=bits.read(6);custom=!!bits.read(1);if(first.hasInstancedBaselines&&bits.read(1))inst=bits.read(6);if(inst===null)off=bits.read(1)?bits.read(6):0;}
  else{remove=!!bits.read(1);if(bits.read(1))num=bits.read(11);else num+=bits.read(6);if(!remove){custom=!!bits.read(1);if(first.hasInstancedBaselines&&bits.read(1))inst=bits.read(6);}}
  assert.equal(e.entityId,num);assert.equal(e.entryNumber,entries+1);actions[e.wireAction]=(actions[e.wireAction]||0)+1;
  if(remove){assert.equal(e.wireAction,'removed');assert.equal(e.fieldMask,null);assert.equal(e.fields.length,0);reconstructed?.delete(num);entries++;continue;}
  assert.equal(e.kind==='custom',custom);assert.equal(e.headerInstancedIndex,inst);assert.equal(e.headerBaselineOffset,off);
  if(full){assert.equal(e.wireAction,'full');if(inst!==null){assert.equal(e.baselineSource,'instanced baseline');assert.equal(e.baselineReference,inst);}else if(off){assert.equal(e.baselineSource,'previous entry in full packet');assert.equal(e.baselineReference,rows[entries-off].entityId);}else assert.equal(e.baselineSource,'entity baseline');}
  else if(base){assert.equal(e.wireAction,base.has(num)?'updated':'added');}
  const n=bits.read(3);let mask=0n;for(let i=0;i<n;i++)mask|=BigInt(bits.read(8))<<BigInt(8*i);assert.equal(e.fieldMaskBytes,n);assert.equal(BigInt(e.fieldMask),mask);
  const schema=schemas[e.schema];assert(schema);let expectedFields=0;
  for(let i=0;i<64;i++){if((mask&(1n<<BigInt(i)))===0n)continue;const f=schema.fields[i];assert(f);const slot=e.fields[expectedFields++];assert.equal(slot.index,i);assert.equal(slot.name,f.name);const v=numericWireValue(bits,f,first.ingestTime);
   if(f.type==='string'){assert.equal(slot.available,false);assert.equal(slot.excluded,true);}else{assert(slot.available);assert(Number.isFinite(slot.value));assert(Math.abs(slot.value-v)<=Math.max(1e-5,Math.abs(v)*1e-7),JSON.stringify({seq,num,name:f.name,actual:slot.value,expected:v}));values++;}
  }
  reconstructed?.add(num);assert.equal(e.presentFields,expectedFields);assert.equal(e.fields.length,expectedFields);entries++;
 }
 assert.equal(bits.read(16),0);assert.equal(Math.ceil(bits.bit/8),payload.length);assert.equal(entries,rows.length);assert.equal(entries,first.packetEntryCount);if(reconstructed){assert.equal(reconstructed.size,first.entityCount);if(states){states.set(seq,reconstructed);if(states.size>1024)states.delete(states.keys().next().value);}}return {entries,values};
}
for(const file of process.argv.slice(2)){
 const raw=fs.readFileSync(file),packets=packetBytes(raw),r=new Replay(raw);while(!r.step(256)){};const summary=JSON.parse(r.wire_summary()),meta=JSON.parse(r.metadata());assert.equal(summary.cappedFrames,0);assert.equal(summary.invalidSourceFrames,0);assert.equal(summary.entryCount,summary.retainedEntries);assert(summary.retainedNumericValues>0);
 const descs=JSON.parse(r.protocol_service_metadata(14));assert.equal(descs.length,7);assert(descs.every(d=>!d.descriptorDetailsUnavailable&&d.schemaFields.length===d.fieldCount));const schemas=Object.fromEntries(descs.map(d=>[d.deltaName,d.fieldCount]));assert.equal(schemas.entity_state_t,52);assert.equal(schemas.entity_state_player_t,48);assert.equal(schemas.custom_entity_state_t,19);
 const seq=new Set([1,meta.frames]);for(let i=1;i<=Math.min(100,meta.frames);i++)seq.add(i);for(let i=1;i<=meta.frames;i+=Math.max(1,Math.floor(meta.frames/500)))seq.add(i);
 const all=process.env.REPLAY_WIRE_ALL==='1',states=all?new Map():null;const sequences=all?Array.from({length:meta.frames},(_,i)=>i+1):[...seq];
 const actions={};let checkedEntries=0,checkedValues=0;for(const s of sequences){const out=checkPacket(r,packets,s,actions,states);checkedEntries+=out.entries;checkedValues+=out.values;}
 assert(actions.full>0);assert(actions.updated>0);if(all){assert.equal(checkedEntries,summary.retainedEntries);assert.equal(checkedValues,summary.retainedNumericValues);}console.log('PASS independent original packet masks, headers and numeric values',file,{...summary,checkedPackets:sequences.length,checkedEntries,checkedValues,actions});r.free();
}
