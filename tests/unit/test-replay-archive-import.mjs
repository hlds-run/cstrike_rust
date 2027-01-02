import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replayFileKind,selectArchivedDemos,demoFromArchive,MAX_REPLAY_ARCHIVE_BYTES,REPLAY_ARCHIVE_ACCEPT} from '../../src/browser/playback/replay-archive-import.js';
import {MAX_DEM_BYTES,initialReplayTime} from '../../src/browser/playback/replay-upload.js';
import {progressReceipt,createTransferMeter} from '../../src/browser/ui/replay-loading.js';
test('archive file routing includes supported container/stream suffixes, direct DEM keeps larger limit',()=>{
  for(const name of ['demo.zip','demo.RAR','demo.7z','demo.tar','demo.tgz','demo.tar.gz','demo.tbz2','demo.demo.bz2','demo.txz','demo.dem.xz','demo.tzst','demo.dem.zst'])assert.equal(replayFileKind(name),'archive',name);
  assert.equal(replayFileKind('demo.DEM'),'demo');assert.equal(replayFileKind('demo.exe'),null);
  const html=readFileSync(new URL("../../src/browser/index.html",import.meta.url),"utf8");
  const accept=html.match(/id="demo"[^>]+accept="([^"]+)"/)?.[1];assert.equal(accept,REPLAY_ARCHIVE_ACCEPT);
  for(const type of [".zip","application/zip","application/vnd.rar","application/x-7z-compressed"])assert(accept.split(",").includes(type));
  assert.equal(MAX_REPLAY_ARCHIVE_BYTES,256*1024*1024);assert.equal(MAX_DEM_BYTES,1024*1024*1024);
});
test('select only GoldSrc DEM members, preserve map resources and member basename',()=>{
  const dem=new Uint8Array(544);dem.set(new TextEncoder().encode('HLDEMO'));
  const asset={path:'maps/demo.bsp',bytes:new Uint8Array([1,2,3])};
  const {demos,assets}=selectArchivedDemos([{path:'one/demo.dem',bytes:dem},{path:'two/demo2.DEM',bytes:dem},{path:'invalid.dem',bytes:new Uint8Array(544)},asset]);
  assert.equal(demos.length,2);assert.deepEqual(assets,[asset]);assert.equal(demoFromArchive(demos[0]).name,'demo.dem');assert.equal(demoFromArchive(demos[1]).size,544);
});
test('progress reports true fraction and ETA only with measured denominator',()=>{
  let p=progressReceipt({loaded:5*1024*1024,total:10*1024*1024,elapsed:4});assert.equal(p.fraction,.5);assert.equal(p.eta,4);assert.match(p.detail,/50%.*4s left/);
  p=progressReceipt({loaded:5*1024*1024,total:0,elapsed:4});assert.equal(p.fraction,null);assert.equal(p.eta,null);assert.match(p.detail,/elapsed/);assert.doesNotMatch(p.detail,/%/);
  p=progressReceipt({loaded:12,total:10,elapsed:1});assert.equal(p.fraction,null);
});
test('stream progress preserves final source URL for allowlist checks and measures bytes',async()=>{
  const receipts=[],response=new Response(new Uint8Array(4096),{headers:{'content-length':'4096'}});
  Object.defineProperty(response,'url',{value:'https://example.invalid/final'});
  const meter=createTransferMeter(r=>receipts.push(r),async()=>response);
  const wrapped=await meter('https://example.invalid/initial');assert.equal(wrapped.url,response.url);assert.equal((await wrapped.arrayBuffer()).byteLength,4096);assert.equal(receipts.at(-1).loaded,4096);assert.equal(receipts.at(-1).total,4096);
});
test('initial preview selects twentieth actual sample, starts after POV sign-on, skips missing view',()=>{
  const frame=t=>JSON.stringify({pov:t>=10.3?{origin:[1,2,3],angles:[0,0,0]}:null});
  const decoder={frame,adjacent_frame_time:(t,d)=>Math.round((t+.01)*100)/100};
  assert.equal(initialReplayTime(decoder,{start:0,playbackStart:10,end:15,hltv:false}),10.32);
  assert.equal(initialReplayTime({...decoder,frame:()=>JSON.stringify({players:[{origin:[1,2,3],angles:[0,0,0],solid:2}]})},{start:10,end:15,hltv:true}),10.2);
});
