import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve,dirname,join} from 'node:path';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
const {REPLAY_KZ,REPLAY_KZ_BSP,REPLAY_DEM,REPLAY_BSP,REPLAY_POV,REPLAY_OLD_PKG}=process.env;
assert(REPLAY_KZ&&REPLAY_KZ_BSP&&REPLAY_DEM&&REPLAY_BSP&&REPLAY_POV&&REPLAY_OLD_PKG);
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const old=await import(pathToFileURL(resolve(REPLAY_OLD_PKG,'cstrike_web.js')));
old.initSync({module:fs.readFileSync(join(REPLAY_OLD_PKG,'cstrike_web_bg.wasm'))});
function open(type,path){const d=new type(fs.readFileSync(path));while(!d.step(256)){}return d;}
const kz=open(Replay,REPLAY_KZ),oldKz=open(old.Replay,REPLAY_KZ),events=JSON.parse(kz.local_predicted_events());
assert.equal(events.length,9);assert.equal(kz.frame(756.33),oldKz.frame(756.33));
assert.deepEqual(JSON.parse(kz.prepare_surface_marks(fs.readFileSync(REPLAY_KZ_BSP))),{available:true,count:2});
const before=events[0].frameTime-.01,first=events[0].frameTime+.03,second=events[1].frameTime+.03;
assert.deepEqual(JSON.parse(kz.frame(before)).estimatedDecals,[]);
const one=JSON.parse(kz.frame(first)).estimatedDecals,two=JSON.parse(kz.frame(second)).estimatedDecals;
assert.equal(one.length,1);assert.equal(two.length,2);
assert.deepEqual(two.map(e=>e.time),events.slice(0,2).map(e=>e.frameTime));
assert(two.every(e=>e.source==='recordedLocalPredictionProjection'&&e.estimated&&e.slot===1&&e.eventIndex===12&&e.script==='events/usp.sc'));
assert(two.every(e=>e.name.startsWith('{shot')&&e.origin.every(Number.isFinite)));
assert.deepEqual(JSON.parse(kz.frame(859)).estimatedDecals,two,'remaining seven have uncertain brush placement and must not be fabricated');
assert.deepEqual(JSON.parse(kz.frame(first)).estimatedDecals,one,'rewind removes future mark');
assert.deepEqual(JSON.parse(kz.frame(second)).estimatedDecals,two);
for(const t of [before,first,second,758,800,859]){
 const a=JSON.parse(kz.frame(t)),b=JSON.parse(oldKz.frame(t));delete a.estimatedDecals;delete b.estimatedDecals;assert.deepEqual(a,b);
}
assert.deepEqual(JSON.parse(kz.prepare_surface_marks(fs.readFileSync(REPLAY_BSP))),{available:false,count:0});
assert.deepEqual(JSON.parse(kz.frame(859)).estimatedDecals,[]);kz.free();oldKz.free();
const pov=open(Replay,REPLAY_POV);assert.equal(JSON.parse(pov.metadata()).mapCrc,0);
assert.deepEqual(JSON.parse(pov.prepare_surface_marks(fs.readFileSync(REPLAY_KZ_BSP))),{available:false,count:0});pov.free();
const hltv=open(Replay,REPLAY_DEM),oldHltv=open(old.Replay,REPLAY_DEM),bsp=fs.readFileSync(REPLAY_BSP);
assert.deepEqual(JSON.parse(hltv.prepare_surface_marks(bsp)),JSON.parse(oldHltv.prepare_surface_marks(bsp)));
const m=JSON.parse(hltv.metadata());
for(let i=0;i<80;i++){const t=m.start+(m.end-m.start)*i/79;assert.deepEqual(JSON.parse(hltv.frame(t)),JSON.parse(oldHltv.frame(t)));}
hltv.free();oldHltv.free();console.log('PASS actual KZ two time-accurate local projections, seven conservative omissions, rewind and wrong/zero CRC rejection; 80 full HLTV snapshots unchanged');
