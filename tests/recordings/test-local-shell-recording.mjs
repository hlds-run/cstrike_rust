import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
const {REPLAY_KZ,REPLAY_DEM,REPLAY_POV,REPLAY_OLD_PKG}=process.env;
assert(REPLAY_KZ&&REPLAY_DEM&&REPLAY_POV&&REPLAY_OLD_PKG);
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const old=await import(pathToFileURL(resolve(REPLAY_OLD_PKG,'cstrike_web.js')));
old.initSync({module:fs.readFileSync(join(REPLAY_OLD_PKG,'cstrike_web_bg.wasm'))});
function open(type,path){const d=new type(fs.readFileSync(path));while(!d.step(256)){}return d;}
const isLocal=e=>e.kind==='shell'&&e.source==='recordedLocalPrediction';
for(const path of [REPLAY_KZ,REPLAY_POV,REPLAY_DEM]){
 const r=open(Replay,path),o=open(old.Replay,path);
 const meta=JSON.parse(r.metadata()),all=JSON.parse(r.effect_events()),local=all.filter(isLocal);
 const original=JSON.parse(r.local_predicted_events());
 assert.equal(local.length,meta.hltv?0:path===REPLAY_KZ?9:10);
 assert.deepEqual(all.filter(e=>!isLocal(e)),JSON.parse(o.effect_events()));
 assert.equal(r.local_predicted_events(),o.local_predicted_events());
 assert.equal(r.client_events(),o.client_events());
 assert.equal(r.sound_events(),o.sound_events());
 for(const [i,e] of local.entries()){
  const source=original[i];assert.equal(e.time,source.frameTime);assert.equal(e.packetSequence,source.packetSequence);assert.equal(e.frameCommandOrdinal,source.frameCommandOrdinal);assert.equal(e.eventIndex,source.eventIndex);
  assert.equal(e.slot,meta.localSlot);assert.equal(e.attachment,1);assert.equal(e.model,'models/pshell.mdl');assert.equal(e.viewModel,'models/v_usp.mdl');
  assert(e.estimatedAttachment&&e.estimatedTrajectory);assert(e.animationTime<=e.time);assert.notDeepEqual(e.velocityRight,e.velocityLeft);
  const raw=JSON.parse(o.frame(e.time)).pov;
  assert.deepEqual(e.gunOrigin,raw.gunOrigin);assert.deepEqual(e.gunAngles,raw.angles);assert.equal(e.viewModel,raw.viewModel);
  if(e.animationSource==='recordedWeaponAnimation') {assert.equal(e.animationSequence,raw.weaponAnimation);assert.equal(e.animationTime,raw.weaponAnimationTime);}
  if(i===0)assert.equal(e.animationSource,'recordedWeaponAnimation');
 }
 if(local.length){
  const assets=JSON.parse(r.effect_assets());assert(assets.some(e=>e.kind==='localShellViewModel'&&e.model==='models/v_usp.mdl'));assert(assets.some(e=>e.kind==='shell'&&e.model==='models/pshell.mdl'));
  const t=local[0].time;assert.equal(JSON.parse(r.frame(t-.001)).effects.filter(isLocal).length,0);
  assert.equal(JSON.parse(r.frame(t+.001)).effects.filter(isLocal).length,1);
  assert.equal(JSON.parse(r.frame(t-.001)).effects.filter(isLocal).length,0);
  const end=local.at(-1).time+2.01;assert.equal(JSON.parse(r.frame(end)).effects.filter(isLocal).length,0);
  assert.equal(JSON.parse(r.frame(t+.001)).effects.filter(isLocal).length,1);
 }
 for(let i=0;i<80;i++){
  const t=meta.start+(meta.end-meta.start)*i/79;
  const a=JSON.parse(r.frame(t)),b=JSON.parse(o.frame(t));
  a.effects=a.effects.filter(e=>!isLocal(e));assert.deepEqual(a,b);
 }
 console.log('PASS actual frame-associated shell cues, exact original API and prior effects',path,local.length);
 r.free();o.free();
}
