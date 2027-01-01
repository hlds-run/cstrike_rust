import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
// Compare the currently built WASM to a version-pinned earlier package using
// actual DEM fixtures. Three alternating runs reduce warm-up/order bias.
const oldPath=process.env.REPLAY_OLD_PKG,newPath=process.env.REPLAY_NEW_PKG||new URL('../../src/browser/playback/pkg',import.meta.url).pathname;
assert(oldPath&&process.argv.length>2,'Set REPLAY_OLD_PKG and provide actual DEM paths');
const modules=await Promise.all([oldPath,newPath].map(async p=>{const m=await import(pathToFileURL(path.resolve(p,'cstrike_web.js')).href);m.initSync({module:fs.readFileSync(path.resolve(p,'cstrike_web_bg.wasm'))});return m}));
for(const file of process.argv.slice(2)){
 const bytes=fs.readFileSync(file),times=[[],[]];let frames;
 for(let run=0;run<3;run++)for(let n=0;n<2;n++){
  const i=(n+run)%2,start=performance.now(),replay=new modules[i].Replay(bytes);while(!replay.step(256)){};
  times[i].push(performance.now()-start);const count=JSON.parse(replay.metadata()).frames;if(frames===undefined)frames=count;assert.equal(count,frames);replay.free();
 }
 const med=times.map(a=>a.sort((x,y)=>x-y)[1]);
 console.log(JSON.stringify({file,bytes:bytes.length,frames,medianOldMs:Math.round(med[0]),medianNewMs:Math.round(med[1]),speedup:+(med[0]/med[1]).toFixed(2)}));
}
