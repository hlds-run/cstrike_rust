import assert from "node:assert/strict";
import fs from "node:fs";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {isRadioEffect,prepareEffects,stereoGain} from "../../src/browser/audio/replay-audio.js";
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
for(const f of process.argv.slice(2)){
 const replay=new Replay(fs.readFileSync(f));while(!replay.step(1024)){}
 const meta=JSON.parse(replay.metadata()),raw=JSON.parse(replay.sound_events());
 const receipts=JSON.parse(replay.protocol_user_metadata()).filter(e=>e.message==="SendAudio");
 const scheduled=prepareEffects(raw).events.filter(e=>e.source==="recordedRadio");
 const counts={};
 for(const e of scheduled){
   assert(isRadioEffect(e.path));assert(e.time>=meta.start&&e.time<=meta.end);
   assert(receipts.some(r=>r.time===e.time&&r.sender===e.sender&&r.pitch===e.pitch&&r.path===e.path));
   assert.deepEqual(stereoGain(e,{slot:32,origin:[99999,0,0],angles:[0,90,0]}),[1,1]);
   assert.deepEqual(stereoGain(e,null),[1,1]);assert.equal(e.endAt,null);
   counts[e.path]=(counts[e.path]||0)+1;
 }
 const keys=new Set(receipts.map(r=>JSON.stringify([r.time,r.sender,r.pitch,r.path])));
 assert.equal(scheduled.length,keys.size);
 assert(scheduled.length>0);
 console.log(JSON.stringify({f,meta,counts,receipts:receipts.length,scheduled:scheduled.length,first:scheduled.slice(0,5),fire:scheduled.find(e=>e.path.endsWith("ct_fireinhole.wav"))}));
 replay.free();
}
