import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {ProtocolFieldIndex} from '../../src/browser/review/replay-protocol-fields.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
function packetBytes(b){const directory=b.readInt32LE(540),n=b.readInt32LE(directory),packets=new Map();
 for(let section=0;section<n;section++){const entry=directory+4+92*section,start=b.readInt32LE(entry+84),end=start+b.readInt32LE(entry+88);let at=start;
  while(at<end){const id=b[at],p=at+9,size=id===0||id===1?468+b.readInt32LE(p+464):id===8?24+b.readInt32LE(p+4):id===9?4+b.readInt32LE(p):({2:0,3:64,4:32,5:0,6:84,7:8})[id];assert(Number.isInteger(size)&&size>=0&&p+size<=end);
   if(id===0||id===1){const seq=b.readUInt32LE(p+436),data=b.subarray(p+468,p+size);let list=packets.get(seq);if(!list)packets.set(seq,list=[]);list.push(data);}
   at=p+size;if(id===5)break;
  }
 }return packets;
}
class Bits{constructor(data){this.data=data;this.bit=0;}read(n){assert(n>=0&&n<=32&&this.bit+n<=this.data.length*8);let v=0;for(let i=0;i<n;i++){v+=((this.data[this.bit>>3]>>(this.bit&7))&1)*2**i;this.bit++;}return v;}signed(n){const sign=this.read(1),value=this.read(n-1);return sign?-value:value;}}
function payload(packets,row,id){const off=row.packetPayloadOffset,len=row.payloadBytes;
 assert(Number.isInteger(off)&&off>0&&len>0);
 const matching=(packets.get(row.sourcePacketSequence)||[]).filter(b=>b[off-1]===id&&b.length>=off+len);assert(matching.length,JSON.stringify({id,seq:row.sourcePacketSequence,off,len}));
 const first=matching[0].subarray(off,off+len);assert(matching.every(b=>first.equals(b.subarray(off,off+len))),'ambiguous source packet');return first;
}
function decodeField(bits,f){const read=()=>f.signed?bits.signed(f.significantBits):bits.read(f.significantBits),scaled=f.premultiply<.9999||f.premultiply>1.0001;
 if(f.type==='string'){while(bits.read(8)!==0){}return null;}
 if(f.type==='float'){const v=Math.fround(read());return scaled?Math.fround(v/f.premultiply):v;}
 if(f.type==='integer'){const v=read();assert(!scaled,'unexpected scaled integer in actual event_t');return f.signed?v|0:v>>>0;}
 throw Error('Unexpected actual event schema field '+f.type);
}
function decodeArgs(bits,wire,schemas){assert(wire);const schema=schemas.get(wire.schemaVersion);assert(schema);
 const maskBytes=bits.read(3);let mask=0n;for(let i=0;i<maskBytes;i++)mask|=BigInt(bits.read(8))<<BigInt(8*i);
 assert.equal(wire.fieldMaskBytes,maskBytes);assert.equal(BigInt(wire.fieldMask),mask);
 let n=0,numeric=0;
 for(let i=0;i<64;i++)if(mask&(1n<<BigInt(i))){
  const f=schema[i],field=wire.fields[n++];assert(f&&field);assert.equal(field.index,i);assert.equal(field.name,f.name);
  const v=decodeField(bits,f);if(f.type==='string'){assert.equal(field.excluded,true);assert.equal(field.available,false);}else{assert(field.available);assert(Math.abs(field.value-v)<=Math.max(1e-5,Math.abs(v)*1e-7),JSON.stringify({f,actual:field.value,expected:v}));numeric++;}
 }
 assert.equal(n,wire.presentFields);assert.equal(n,wire.fields.length);assert.equal(numeric,wire.numericFields);return numeric;
}
for(const path of process.argv.slice(2)){
 const raw=fs.readFileSync(path),packets=packetBytes(raw),r=new Replay(raw);while(!r.step(256)){}
 const inv=JSON.parse(r.protocol_inventory()),flat=JSON.parse(r.protocol_client_metadata()),pings=JSON.parse(r.events()).filter(e=>e.kind==='ping'),schemaRows=JSON.parse(r.protocol_service_metadata(14)).filter(s=>s.deltaName==='event_t');
 const schemas=new Map(schemaRows.map(s=>[s.schemaVersion,s.schemaFields])),ix=new ProtocolFieldIndex(),summary={eventPackets:0,reliablePackets:0,pingPackets:0,eventEntries:0,pingEntries:0,numericValues:0};
 const eventRows=[],pingRows=[];
 for(const id of [3,17,21]){
  const expected=inv.find(e=>e.group==='Service'&&e.id===String(id))?.count??0,rows=JSON.parse(r.protocol_service_metadata(id));
  assert.equal(rows.length,expected);
  ix.ingestServices(rows);
  for(const row of rows){
   assert(row.originalPacket);const bits=new Bits(payload(packets,row,id));
   if(id===17){
    summary.pingPackets++;assert(!row.entriesTruncated);
    let i=0;
    while(bits.read(1)){const wireSlot=bits.read(5),ping=bits.read(12),loss=bits.read(7),e=row.players[i++];
     assert.deepEqual(e,{wireSlot,slot:wireSlot+1,ping,loss});pingRows.push({kind:'ping',serviceId:17,time:row.time,slot:wireSlot+1,ping,loss});
    }
    assert.equal(i,row.playerEntryCount);assert.equal(i,row.retainedPlayerEntries);assert.equal(i,row.players.length);summary.pingEntries+=i;
   }else{
    if(id===3)summary.eventPackets++;else summary.reliablePackets++;
    const count=id===3?bits.read(5):1;assert.equal(count,row.eventCount);assert.equal(count,row.events.length);assert.equal(count,row.retainedEventCount);assert(!row.eventsTruncated);
    for(let i=0;i<count;i++){
     const e=row.events[i];assert.equal(e.packetEventOrdinal,i);assert.equal(e.sourcePacketSequence,row.sourcePacketSequence);assert.equal(e.packetPayloadOffset,row.packetPayloadOffset);assert.equal(e.packetTime,row.time);
     assert.equal(bits.read(10),e.eventIndex);
     let packet=null;if(id===3&&bits.read(1))packet=bits.read(11);
     assert.equal(e.packetEntityIndex,packet);
     const argsPresent=id===21?true:!!bits.read(1);assert.equal(e.argumentsWirePresent,argsPresent);
     if(argsPresent){summary.numericValues+=decodeArgs(bits,e.wireArguments,schemas);assert(e.argumentsPresent);}else{assert.equal(e.wireArguments,null);assert(!e.argumentsPresent);}
     const delayPresent=!!bits.read(1);assert.equal(e.delayWirePresent,delayPresent);
     const delay=delayPresent?Math.fround(Math.fround(bits.read(16))/100):id===21?0:null;
     assert.equal(e.delay,delay);assert.equal(e.time,Math.fround(row.time+(delay??0)));
     eventRows.push(e);summary.eventEntries++;
    }
   }
   assert.equal(Math.max(1,Math.ceil(bits.bit/8)),row.payloadBytes);
  }
  for(let offset=0;offset<expected;offset+=100){const p=JSON.parse(r.protocol_occurrences('Service',String(id),offset)),details=ix.details('Service',String(id),p);assert(details.every(d=>d.match==='indexedOccurrence'&&d.records.length===1&&d.records[0].fields.originalPacket));}
 }
 // Preserve every original per-player ping and event entry independently of packet grouping.
 const sort=(a,b)=>a.packetTime-b.packetTime||a.sourcePacketSequence-b.sourcePacketSequence||a.packetPayloadOffset-b.packetPayloadOffset||a.packetEventOrdinal-b.packetEventOrdinal;
 assert.deepEqual(eventRows.sort(sort),flat.sort(sort));
 assert.deepEqual(pingRows.sort((a,b)=>a.time-b.time),pings);
 console.log('PASS independent original service packet bits, event masks/selected values, ping slot/loss, and exact occurrence grouping',path,summary);
 r.free();
}
