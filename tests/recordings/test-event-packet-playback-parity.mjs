import fs from 'node:fs';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {resolve,join} from 'node:path';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
const oldPath=process.env.REPLAY_OLD_PKG;assert(oldPath);
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const old=await import(pathToFileURL(resolve(oldPath,'cstrike_web.js')));old.initSync({module:fs.readFileSync(join(oldPath,'cstrike_web_bg.wasm'))});
function open(type,path){const d=new type(fs.readFileSync(path));while(!d.step(256)){}return d;}
for(const file of process.argv.slice(2)){
 const a=open(Replay,file),b=open(old.Replay,file),meta=JSON.parse(a.metadata());
 for(const key of ['metadata','events','client_events','sound_events','effect_events','effect_assets','local_predicted_events','local_hud_events','director_events','protocol_inventory','protocol_user_metadata','protocol_sound_metadata','protocol_temp_metadata','wire_summary'])assert.deepEqual(JSON.parse(a[key]()),JSON.parse(b[key]()),key);
 const original=JSON.parse(b.protocol_client_metadata());
 const expanded=JSON.parse(a.protocol_client_metadata()).map(({sourcePacketSequence,packetPayloadOffset,packetEventOrdinal,argumentsWirePresent,delayWirePresent,wireArguments,...row})=>row);
 assert.deepEqual(expanded,original);
 for(let i=0;i<160;i++){const t=meta.start+(meta.end-meta.start)*i/159;assert.deepEqual(JSON.parse(a.frame(t)),JSON.parse(b.frame(t)));}
 a.free();b.free();console.log('PASS 160 complete old playback frames and original APIs unchanged',file);
}
