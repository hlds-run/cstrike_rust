import assert from "node:assert/strict";
import {examples,findExample,fetchPinned,fetchExampleDemo,mergeExampleWads} from "../../src/browser/playback/replay-examples.js";
assert.equal(examples.length,18);
assert.equal(new Set(examples.map(e=>e.id)).size,examples.length);
assert(new Set(examples.map(e=>e.map)).size>=5);
assert.equal(findExample("https://example.com/evil.dem"),null);
const nuke=findExample("f0rest-nuke-2022");
assert(nuke&&nuke.map==="de_nuke"&&nuke.slot===3);
const archiveIds=["f0rest-nuke-2022","kz-highblock-meel","bhop-goldbhop-topoviygus","bhop-goldbhop-meel","bhop-goldbhop-lsd","kz-drewbie-longjumps"];
assert(examples.every(e=>(e.demo.url.startsWith("https://raw.githubusercontent.com/")||archiveIds.includes(e.id))&&e.demo.sha256.length===64));
const wr=findExample("bhop-goldbhop-topoviygus");
assert.equal(wr.detail,"bkz_goldbhop · Bhop · POV · 01:25.32");
assert(!examples.some(e=>e.id==="bhop-goldbhop-meel"));
assert.equal(findExample("bhop-goldbhop-meel").filename,"bkz_goldbhop_MEEL_0135.73.dem");
for(const invalid of [{...wr.demo,url:wr.demo.url+"?fake=1"},{...wr.demo,bytes:wr.demo.bytes-1},{...wr.demo,sha256:"0".repeat(64)}])await assert.rejects(fetchPinned(invalid,{fetcher:async()=>{throw Error("must never fetch")}}),/Invalid/);
const archiveFiles=archiveIds.flatMap(id=>{const e=findExample(id);assert(e);return [e.demo,e.bsp].filter(file=>file&&file.url.includes("view_archive.php"));});
for(const original of archiveFiles){
 for(const file of [{...original,url:original.url+"&other=1"},{...original,bytes:original.bytes-1},{...original,sha256:"0".repeat(64)}]){
  await assert.rejects(fetchPinned(file,{fetcher:async()=>{throw Error("must never fetch");}}),/Invalid/);
 }
 await assert.rejects(fetchPinned(original,{fetcher:async()=>{throw Error("archive source accepted");}}),/archive source accepted/);
}
const bytes=new Uint8Array([0,2,7,9]),sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
const resource={url:"https://raw.githubusercontent.com/example/test/abc/example.dem",bytes:4,sha256:sha};
let progress=0;
assert.deepEqual(await fetchPinned(resource,{fetcher:async()=>new Response(bytes),onProgress:n=>progress=n}),bytes);
assert.equal(progress,4);
await assert.rejects(fetchPinned(resource,{fetcher:async()=>new Response(new Uint8Array(8))}),/exceeds/);
await assert.rejects(fetchPinned(resource,{fetcher:async()=>new Response(new Uint8Array(3))}),/incomplete/);
await assert.rejects(fetchPinned(resource,{fetcher:async()=>new Response(new Uint8Array(4))}),/integrity/);
await assert.rejects(fetchPinned({...resource,url:"https://example.com/file"},{fetcher:async()=>{throw Error("must never fetch");}}),/Invalid/);
console.log("PASS allowlisted demo links, bounded streaming, integrity and unknown IDs");

import {deflateRawSync} from "node:zlib";
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),x=>x.toString(16).padStart(2,"0")).join("");
const packed=deflateRawSync(bytes),archive=new Uint8Array(packed.length+8);archive.set(packed,4);
const zip={...resource,bytes:archive.length,sha256:await digest(archive),entry:{offset:4,packedBytes:packed.length,method:8,bytes:bytes.length,sha256:await digest(bytes)}};
assert.deepEqual(await fetchExampleDemo(zip,{fetcher:async()=>new Response(archive)}),bytes);
await assert.rejects(fetchExampleDemo({...zip,entry:{...zip.entry,bytes:1}},{fetcher:async()=>new Response(archive)}),/exceeds/);
await assert.rejects(fetchExampleDemo({...zip,entry:{...zip.entry,sha256:"0".repeat(64)}},{fetcher:async()=>new Response(archive)}),/integrity/);
await assert.rejects(fetchExampleDemo({...zip,entry:{...zip.entry,offset:999}},{fetcher:async()=>new Response(archive)}),/Invalid pinned ZIP member/);
const empty=new Uint8Array(12);empty.set([87,65,68,51]);new DataView(empty.buffer).setUint32(8,12,true);
assert.deepEqual(new Uint8Array(mergeExampleWads([empty,empty])),empty);
assert.throws(()=>mergeExampleWads([bytes]),/Invalid WAD3/);
console.log("PASS bounded ZIP member inflate, archive and member integrity, WAD merge bounds");
