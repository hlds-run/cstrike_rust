import assert from "node:assert/strict";
import {validateHDPack,readLocalHDPack,hdSha} from "../../src/browser/render/replay-hd-textures.js";
const hash="a".repeat(64),bytes=new Uint8Array([1,2,3,4]),h=await hdSha(bytes);
const model={name:"Test model",sha256:hash},entry={index:1,name:"WALL",sourceWidth:16,sourceHeight:16,width:64,height:64,path:"textures/1.png",bytes:4,sha256:h,packOffset:0};
const m={version:1,map:"de_train",bspSha256:hash,wadSha256:hash,model,textures:[entry],payload:{bytes:4,sha256:h,parts:[{path:"part-0.bin",bytes:4,sha256:h}]}};
assert.equal(validateHDPack(m,"de_train"),m);
const invalids=[
  {...m,map:"../de_train"}, {...m,bspSha256:"wrong"}, {...m,model:null}, {...m,textures:[]},
  {...m,textures:[{...entry,path:"https://evil.example/1.png"}]},
  {...m,textures:[{...entry,width:8192}]},
  {...m,textures:[{...entry,packOffset:1}]},
  {...m,textures:[entry,entry]},
  {...m,payload:{...m.payload,sha256:"bad"}},
  {...m,payload:{...m.payload,parts:[{...m.payload.parts[0],path:"../bad"}]}},
  {...m,payload:{...m.payload,parts:[{...m.payload.parts[0],bytes:4*1024*1024}]}},
];
for(const value of invalids)assert.throws(()=>validateHDPack(value,"de_train"));
const data=new TextEncoder().encode(JSON.stringify(m)),prefix=new Uint8Array(12);
prefix.set(new TextEncoder().encode("GSHDPK1\n"));new DataView(prefix.buffer).setUint32(8,data.length,true);
const local=new Blob([prefix,data,bytes]);
const loaded=await readLocalHDPack(local,"de_train");assert.deepEqual(loaded.payload,bytes);
await assert.rejects(readLocalHDPack(local,"de_dust2"));
await assert.rejects(readLocalHDPack(new Blob([prefix,data,new Uint8Array([1,2,9,4])]),"de_train"));
console.log("PASS HD manifest hashes, paths, chunk/range/size bounds and local checksum");
