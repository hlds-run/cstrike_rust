import assert from "node:assert/strict";
import {File} from "node:buffer";
import {ReplayAudio,hdEffectPath,validateHdEffect,importHdEffectPack} from "../../src/browser/audio/replay-audio.js";
function wav(rate=48000,bits=16,frames=Math.floor(rate*.15),channels=1){
  const stride=bits*channels/8,b=Buffer.alloc(44+frames*stride);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(channels,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*stride,28);b.writeUInt16LE(stride,32);b.writeUInt16LE(bits,34);b.write("data",36);b.writeUInt32LE(b.length-44,40);
  return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
}
const path="sound/weapons/c4_click.wav",stockPath="sound/weapons/c4_plant.wav",bytes=wav();
const file=(path,buffer=bytes,relative="")=>{const f=new File([buffer],path);Object.defineProperty(f,"webkitRelativePath",{value:relative});return f;};
assert.equal(hdEffectPath(file("C4_Click.wav")),path);
assert.equal(hdEffectPath(file("c4_click.wav",bytes,"cstrike/sound/weapons/C4_Click.wav")),path);
assert.equal(hdEffectPath(file("c4_click.wav",bytes,"pack/../sound/weapons/c4_click.wav")),null);
assert.equal(hdEffectPath(file("song.wav",bytes,"pack/sound/music/song.wav")),null);
assert.equal(hdEffectPath(file("flies.wav")),null);
assert.equal(hdEffectPath(file("unknown.wav")),null);
assert.equal(validateHdEffect(bytes).rate,48000);assert.equal(validateHdEffect(bytes).bits,16);
assert.equal(validateHdEffect(wav(22050,8)),null);assert.equal(validateHdEffect(wav(48000,16,4800,2)),null);
assert.equal(validateHdEffect(bytes.slice(0,-2)),null);assert.equal(validateHdEffect(wav(48000,16,48000*13)),null);
const corrupt=bytes.slice(0);new DataView(corrupt).setUint32(28,123,true);assert.equal(validateHdEffect(corrupt),null);
const {pack,invalid,skipped,duplicates}=await importHdEffectPack([file("c4_click.wav"),file("c4_click.wav"),file("c4_plant.wav",wav(22050,8)),file("song.mp3")]);
assert.equal(pack.size,1);assert.equal(duplicates,1);assert.equal(invalid,1);assert.equal(skipped,1);
const original=wav(22050,8);const prior=globalThis.fetch;let requests=0;
globalThis.fetch=async()=>{requests++;return {ok:true,arrayBuffer:async()=>original};};
try{
  const a=new ReplayAudio();a.manifest={files:{[path]:{bytes:original.byteLength},[stockPath]:{bytes:original.byteLength}}};
  a.setHdPack(pack,false);assert.equal(a.hdMode,false);assert.equal((await a.getRaw(path)).local,false);assert.equal(requests,1);
  a.setHdPack(pack,true);assert.equal(a.hdMode,true);assert.equal((await a.getRaw(path)).local,true);assert.equal(requests,1);
  assert.equal((await a.getRaw(stockPath)).local,false);assert.equal(requests,2);
  a.setHdPack(pack,false);assert.equal((await a.getRaw(path)).info.rate,22050);
  // In-flight raw local data cannot enter Original's cache after toggling.
  let release;const slowBlob={arrayBuffer:()=>new Promise(resolve=>release=resolve)};
  a.setHdPack(new Map([[path,{blob:slowBlob,info:validateHdEffect(bytes)}]]),true);
  const pending=a.getRaw(path);a.setHdPack(pack,false);release(bytes);assert.equal(await pending,null);assert.equal(a.rawCache.has(path),false);
  assert.equal((await a.getRaw(path)).local,false);
  // Corrupt local data falls back to original without poisoning stock.
  const bad=new Map([[path,{blob:new Blob([new Uint8Array(64)]),info:validateHdEffect(bytes)}]]);a.setHdPack(bad,true);
  assert.equal((await a.getRaw(path)).local,false);assert.equal(a.hdFailed.has(path),true);assert.equal(a.failed.has(path),false);
}finally{globalThis.fetch=prior;}
console.log("PASS strict local PCM/allowlist validation, original default, per-path fallback, generation-safe HD toggle and corrupt replacement fallback");
