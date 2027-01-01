import assert from 'node:assert/strict';
import {MAX_DEM_BYTES,DEM_CHUNK_BYTES,uploadDemo} from '../../src/browser/playback/replay-upload.js';
const sizes=[],progress=[];
class Input{
  constructor(total){this.total=total;this.read=0;}
  append(chunk){sizes.push(chunk.length);this.read+=chunk.length;}
  finish(){assert.equal(this.read,this.total);return this.total;}
  free(){assert.fail('successful input must not be freed twice');}
}
const bytes=2*DEM_CHUNK_BYTES+17,file=new Blob([new Uint8Array(bytes)]);
assert.equal(await uploadDemo(file,Input,(read,total)=>progress.push([read,total])),bytes);
assert.deepEqual(sizes,[DEM_CHUNK_BYTES,DEM_CHUNK_BYTES,17]);
assert.deepEqual(progress,[[0,bytes],[DEM_CHUNK_BYTES,bytes],[2*DEM_CHUNK_BYTES,bytes],[bytes,bytes]]);
let released=false;
class Failed extends Input{append(){throw Error('test failure');}free(){released=true;}}
await assert.rejects(uploadDemo(new Blob([new Uint8Array(544)]),Failed),/test failure/);assert(released);
await assert.rejects(uploadDemo(new Blob(),Input),/1 GiB/);
assert.equal(MAX_DEM_BYTES,2**30);
console.log('PASS chunk bound, progress, ownership, failed allocation cleanup and limit');
