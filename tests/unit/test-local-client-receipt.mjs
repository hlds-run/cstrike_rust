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
function checkDelta(bits,delta,at){assert(delta?.schema);const n=bits.read(3);let mask=0n;for(let i=0;i<n;i++)mask|=BigInt(bits.read(8))<<BigInt(8*i);assert.equal(n,delta.fieldMaskBytes);assert.equal(mask,BigInt(delta.fieldMask));let fields=0,numeric=0,excluded=0;
 for(let i=0;i<64;i++){if((mask&(1n<<BigInt(i)))===0n)continue;const desc=delta.schema.fields[i],f=delta.fields[fields++];assert(desc);assert.equal(f.index,i);assert.equal(f.name,desc.name);const v=numericWireValue(bits,desc,at);if(desc.type==='string'){assert(f.excluded);assert(!f.available);assert.equal(f.value,null);excluded++;}else{assert(f.available);assert(Math.abs(f.value-v)<=Math.max(1e-5,Math.abs(v)*1e-7),JSON.stringify({name:f.name,actual:f.value,expected:v}));numeric++;}}
 assert.equal(fields,delta.presentFields);assert.equal(fields,delta.fields.length);assert.equal(numeric,delta.numericFields);return {numeric,excluded};
}
for(const file of process.argv.slice(2)){const raw=fs.readFileSync(file),packets=packetBytes(raw),r=new Replay(raw);while(!r.step(256)){};const summary=JSON.parse(r.protocol_client_receipt_summary()),meta=JSON.parse(r.metadata()),rows=JSON.parse(r.protocol_service_metadata(15));
 if(meta.hltv){assert.equal(summary.retainedPackets,0);assert(rows.every(e=>e.hltvNoPayload&&e.payloadBytes===0&&e.recipientSlot===null&&e.clientReceiptAvailable===false));console.log('PASS HLTV zero-payload markers do not acquire fictitious local receipts');r.free();continue;}
 assert.equal(rows.length,summary.retainedPackets);assert(rows.every(x=>x.clientReceiptAvailable));let weapons=0,numeric=0,excluded=0;
 for(const row of rows){const p=JSON.parse(r.protocol_client_receipt(row.clientReceiptIndex));assert(p.available);assert.equal(p.recipientSlot,meta.localSlot);assert.equal(p.time,row.time);assert.equal(p.sourcePacketSequence,row.sourcePacketSequence);const off=p.packetPayloadOffset,len=p.packetPayloadBytes;
  const packet=(packets.get(p.sourcePacketSequence)||[]).find(b=>b[off-1]===15&&b.length>=off+len);assert(packet);const bits=new Bits(packet.subarray(off,off+len));const delta=bits.read(1)?bits.read(8):null;assert.equal(delta,p.deltaSequenceByte);
  let out=checkDelta(bits,p.clientData,p.decoderTimeBase);numeric+=out.numeric;excluded+=out.excluded;
  let n=0;while(bits.read(1)){const index=bits.read(6),w=p.weapons[n++];assert(w);assert.equal(w.weaponIndex,index);out=checkDelta(bits,w.delta,p.decoderTimeBase);numeric+=out.numeric;excluded+=out.excluded;}
  assert.equal(n,p.weaponDeltaCount);assert.equal(n,p.retainedWeaponDeltas);assert.equal(Math.ceil(bits.bit/8),len);weapons+=n;
 }
 assert.equal(weapons,summary.weaponDeltaCount);assert.equal(numeric,summary.numericValues);assert(excluded>0);assert(weapons>0);assert.equal(JSON.parse(r.protocol_client_receipt(99999999)).available,false);console.log('PASS independently parsed every local client/weapon packet mask and numeric field',file,{...summary,excludedStringFields:excluded,firstWeaponReceipt:rows.findIndex(x=>x.weaponDeltaCount>0)});r.free();
}
