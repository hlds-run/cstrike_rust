import fs from 'node:fs';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const newPath=process.env.REPLAY_NEW_PKG||new URL('../../src/browser/playback/pkg',import.meta.url).pathname,oldPath=process.env.REPLAY_OLD_PKG;assert(oldPath);
const [old,current]=await Promise.all([oldPath,newPath].map(async p=>{const m=await import(pathToFileURL(p+'/cstrike_web.js'));m.initSync({module:fs.readFileSync(p+'/cstrike_web_bg.wasm')});return m}));
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const keys=['metadata','events','sound_events','client_events','director_events','local_hud_events','effect_events','effect_assets','spray_inventory','overview_seeds','wire_summary','protocol_inventory','protocol_client_metadata','protocol_temp_metadata','protocol_user_metadata','protocol_sound_metadata','local_predicted_events'];
for(const f of process.argv.slice(2)){
 const data=fs.readFileSync(f),a=new old.Replay(data),b=new current.Replay(data);
 while(!a.step(256)){};
 let preview=null,rawFrames=0,interleaved=0,extensions=0;
 while(!b.step(4)){
   if(!preview){preview=JSON.parse(b.preview_metadata());if(preview){assert(preview.frames>=1000);assert(preview.frames<JSON.parse(a.metadata()).frames);rawFrames=preview.frames;for(const k of ['events','local_hud_events','sound_events','client_events','effect_assets','spray_inventory','director_events'])JSON.parse(b[k]());}}
   if(preview&&interleaved>0&&interleaved%48===0){const next=JSON.parse(b.preview_metadata());if(next&&next.end>preview.end+8){b.finish_preview();preview=next;extensions++;for(const k of ["events","local_hud_events","sound_events","client_events","effect_assets","spray_inventory","director_events"])JSON.parse(b[k]());}}
   if(preview){const first=preview.playbackStart??preview.start,now=first+(preview.end-first)*((interleaved++%20)/20);const frame=JSON.parse(b.frame(now));assert(frame.players||frame.pov);}
 }
 assert(preview,'recording must make an early playable prefix');b.finish_preview();
 const meta=JSON.parse(a.metadata());
 for(const key of keys)assert.equal(hash(a[key]()),hash(b[key]()),key);
 for(let i=0;i<160;i++){const t=meta.start+(meta.end-meta.start)*i/159;assert.equal(hash(a.frame(t)),hash(b.frame(t)),'final frame '+i);}
 console.log('PASS',f,'preview at',rawFrames,'/',meta.frames,'frames, interleaved',interleaved,'frame requests;',extensions,'prefix extensions; exact final replay/event parity');
 a.free();b.free();
}
