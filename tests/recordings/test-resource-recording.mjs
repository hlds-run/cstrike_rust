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

for(const file of process.argv.slice(2)){
 const raw=fs.readFileSync(file),packets=packetBytes(raw),r=new Replay(raw);while(!r.step(256)){};const meta=JSON.parse(r.metadata()),headers=JSON.parse(r.protocol_service_metadata(43));assert(headers.length>0);let total=0,displayed=0,omitted=0,checks=0;
 for(const row of headers){assert(row.resourceReceiptAvailable);const first=JSON.parse(r.resource_receipt(row.resourceReceiptIndex,0,''));assert(first.available);assert.equal(first.time,row.time);assert.equal(first.declaredResources,row.resourceCount);assert.equal(first.retainedResources,row.resourceCount);
  const rows=[...first.resources];for(let at=first.pageSize;at<first.retainedResources;at+=first.pageSize){const next=JSON.parse(r.resource_receipt(row.resourceReceiptIndex,at,''));assert.equal(next.offset,at);rows.push(...next.resources);}assert.equal(rows.length,first.retainedResources);
  const off=first.packetPayloadOffset,len=first.packetPayloadBytes;assert.equal(len,row.payloadBytes);const matching=(packets.get(first.sourcePacketSequence)||[]).filter(b=>b[off-1]===43&&b.length>=off+len);assert(matching.length);const payload=matching[0].subarray(off,off+len);assert(matching.every(b=>payload.equals(b.subarray(off,off+len))), 'ambiguous original payload');const bits=new Bits(payload);const n=bits.read(12);assert.equal(n,rows.length);
  const excludedByKind={};
  for(let i=0;i<n;i++){const kind=bits.read(4),name=[];while(true){const b=bits.read(8);if(!b)break;name.push(b);}const index=bits.read(12),size=bits.read(24),flags=bits.read(3);if(flags&4)for(let k=0;k<16;k++)bits.read(8);const reserved=!!bits.read(1);if(reserved)for(let k=0;k<32;k++)bits.read(8);const e=rows[i];assert.equal(e.listIndex,i);assert.equal(e.resourceKind,kind);assert.equal(e.resourceIndex,index);assert.equal(e.downloadBytes,size);assert.equal(e.wireFlags,flags);assert.equal(e.nameBytes,name.length);assert.equal(e.customDigestPresent,!!(flags&4));assert.equal(e.reservedPresent,reserved);assert.equal(e.retainedByCore,!Buffer.from(name).toString('utf8').startsWith('gfx/temp/'));assert(!('md5'in e)&&!('reserved'in e));if(e.name!==null){assert.equal(e.name,Buffer.from(name).toString('utf8'));displayed++;}else{assert(e.nameExcluded);omitted++;let n=Buffer.from(name).toString('utf8');const ext=n.match(/\.[a-z0-9]+$/i)?.[0]??'';const key=kind+':'+ext+(n.includes('\\')?':backslash':'');excludedByKind[key]=(excludedByKind[key]||0)+1;}}
  const present=!!bits.read(1);assert.equal(present,first.consistencyPresent);let last=0,count=0;if(present)while(bits.read(1)){const width=bits.read(1)?5:10,value=bits.read(width);last=width===5?last+value:value;const e=first.consistency[count++];assert(e);assert.equal(e.bitWidth,width);assert.equal(e.encodedValue,value);assert.equal(e.listIndex,last);assert.equal(e.withinDeclaredList,last<n);}assert.equal(count,first.consistencyCount);assert.equal(count,first.retainedConsistencyEntries);assert.equal(Math.ceil(bits.bit/8),len);checks+=count;total+=n;
  const single=JSON.parse(r.resource_receipt(row.resourceReceiptIndex,0,'#0'));assert.equal(single.filteredResources,1);assert.equal(single.resources[0].listIndex,0);assert.equal(JSON.parse(r.resource_receipt(row.resourceReceiptIndex,0,'nonexistent-filter')).filteredResources,0);
  console.log('omitted kinds and suffixes',excludedByKind);
 }
 assert.equal(total,meta.hltv?781:file.includes('kz')?882:837);assert.equal(checks,file.includes('kz')?62:0);assert.equal(displayed,meta.hltv?745:file.includes('kz')?830:793);assert.equal(displayed+omitted,total);assert.equal(JSON.parse(r.resource_receipt(999999,0,'')).available,false);
 console.log('PASS independently parsed every resource-list entry and consistency index',file,{total,displayed,omitted,checks});r.free();
}
