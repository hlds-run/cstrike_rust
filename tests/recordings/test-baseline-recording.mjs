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
function checkDelta(bits,delta,at,schemas){const schema=schemas[delta.schema];assert(schema);const n=bits.read(3);let mask=0n;for(let i=0;i<n;i++)mask|=BigInt(bits.read(8))<<BigInt(8*i);assert.equal(n,delta.fieldMaskBytes);assert.equal(mask,BigInt(delta.fieldMask));let fields=0,numeric=0,excluded=0;
 for(let i=0;i<64;i++){if((mask&(1n<<BigInt(i)))===0n)continue;const desc=schema.fields[i],f=delta.fields[fields++];assert(desc);assert.equal(f.index,i);assert.equal(f.name,desc.name);const v=numericWireValue(bits,desc,at);if(desc.type==='string'){assert(f.excluded);assert(!f.available);assert.equal(f.value,null);excluded++;}else{assert(f.available);assert(Math.abs(f.value-v)<=Math.max(1e-5,Math.abs(v)*1e-7),JSON.stringify({name:f.name,actual:f.value,expected:v}));numeric++;}}
 assert.equal(fields,delta.presentFields);assert.equal(fields,delta.fields.length);assert.equal(numeric,delta.numericFields);return {numeric,excluded};
}

for(const file of process.argv.slice(2)){
 const raw=fs.readFileSync(file),packets=packetBytes(raw),r=new Replay(raw);while(!r.step(256)){};
 const meta=JSON.parse(r.metadata()),headers=JSON.parse(r.protocol_service_metadata(22));assert(headers.length>0);let ordinary=0,instances=0,numeric=0,excluded=0;
 for(const row of headers){
  assert(row.baselineReceiptAvailable);const first=JSON.parse(r.baseline_receipt(row.baselineReceiptIndex,0,''));assert(first.available);assert(!first.packetTraceCapped);assert.equal(first.baselineTime,row.time);assert.equal(first.entityBaselineCount,row.entityBaselineCount);assert.equal(first.instancedBaselineCount,row.instancedBaselineCount);
  const rows=[...first.entities],schemas={...first.schemas};for(let at=first.pageSize;at<first.retainedPacketEntries;at+=first.pageSize){const next=JSON.parse(r.baseline_receipt(row.baselineReceiptIndex,at,''));assert.equal(next.offset,at);rows.push(...next.entities);Object.assign(schemas,next.schemas);}assert.equal(rows.length,first.retainedPacketEntries);
  const off=first.packetPayloadOffset,len=first.packetPayloadBytes;assert.equal(len,row.payloadBytes);const matching=(packets.get(first.sourcePacketSequence)||[]).filter(b=>b[off-1]===22&&b.length>=off+len);assert(matching.length);const payload=matching[0].subarray(off,off+len);assert(matching.every(b=>payload.equals(b.subarray(off,off+len))), 'ambiguous original payload');const bits=new Bits(payload);
  let count=0,max=0;while(bits.peek(16)!==0xffff){const entity=bits.read(11),ty=bits.read(2),entry=rows[count];assert(entry);assert.equal(entry.entityId,entity);assert.equal(entry.entityType,ty);assert.equal(entry.entryNumber,count+1);assert.equal(entry.baselineSource,'zero state');assert.equal(entry.instancedIndex,null);assert.equal(entry.kind==='custom',!!(ty&2));assert.equal(entry.kind==='player',!(ty&2)&&entity>=1&&entity<=32&&schemas[entry.schema].name==='entity_state_player_t');
   const result=checkDelta(bits,entry,first.decoderTimeBase,schemas);numeric+=result.numeric;excluded+=result.excluded;max=Math.max(max,entity);count++;
  }
  assert.equal(bits.read(16),65535);const n=bits.read(6);assert.equal(n,row.instancedBaselineCount);for(let i=0;i<n;i++){const entry=rows[count+i];assert(entry);assert.equal(entry.instancedIndex,i);assert.equal(entry.entityId,null);assert.equal(entry.entityType,null);assert.equal(entry.kind,'instanced');assert.equal(entry.entryNumber,count+i+1);const result=checkDelta(bits,entry,first.decoderTimeBase,schemas);numeric+=result.numeric;excluded+=result.excluded;}
  assert.equal(count,row.entityBaselineCount);assert.equal(max,row.maximumBaselineEntity);assert.equal(count+n,rows.length);assert.equal(Math.ceil(bits.bit/8),len);ordinary+=count;instances+=n;
  const only=JSON.parse(r.baseline_receipt(row.baselineReceiptIndex,0,'0'));assert.equal(only.filteredEntities,1);assert.equal(only.entities[0].entityId,0);
  assert.equal(JSON.parse(r.baseline_receipt(row.baselineReceiptIndex,0,'not-a-matching-model')).filteredEntities,0);
 }
 assert.equal(ordinary,meta.hltv?58:file.includes('kz')?146:101);assert.equal(instances,0);assert.equal(JSON.parse(r.baseline_receipt(999999,0,'')).available,false);
 console.log('PASS independently parsed original baseline packet header, masks and numeric values',file,{ordinary,instances,numeric,excluded});r.free();
}
