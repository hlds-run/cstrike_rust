import fs from 'node:fs';import assert from 'node:assert/strict';import crypto from 'node:crypto';import path from 'node:path';import {pathToFileURL} from 'node:url';
const prev=process.env.REPLAY_BASELINE_PKG;assert(prev);
const a=await import(pathToFileURL(path.resolve(prev,'cstrike_web.js')).href),b=await import('../../src/browser/playback/pkg/cstrike_web.js');a.initSync({module:fs.readFileSync(prev+'/cstrike_web_bg.wasm')});b.initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),newKinds=new Set(['nightVisionToggle','flashlightBattery','flashlightToggle','trainPosition']);
for(const file of process.argv.slice(2)){
 const bytes=fs.readFileSync(file),snapshots=[];
 for(const mod of [a,b]){
  const r=new mod.Replay(bytes);while(!r.step(256)){};const meta=JSON.parse(r.metadata()),times=Array.from({length:80},(_,i)=>meta.start+(meta.end-meta.start)*i/79);times.push(...times.slice().reverse());
  const methods={};for(const name of ['sound_events','client_events','director_events','effect_assets','spray_inventory','overview_seeds','local_hud_events','wire_summary'])methods[name]=hash(r[name]());
  const events=JSON.parse(r.events()).filter(e=>!newKinds.has(e.kind)),users=JSON.parse(r.protocol_user_metadata()).filter(e=>!newKinds.has(e.kind)),inventory=JSON.parse(r.protocol_inventory()).map(({coverage,...row})=>row);
  snapshots.push({meta,methods,events,users,inventory,frames:times.map(t=>hash(r.frame(t)))});r.free();
 }
 assert.deepEqual(snapshots[0],snapshots[1]);console.log('PASS unchanged legacy events, original fields, inventory counts and playback frames',file,160);
}
