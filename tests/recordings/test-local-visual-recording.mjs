import fs from 'node:fs';import assert from 'node:assert/strict';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {HudTimeline} from '../../src/browser/hud/replay-hud.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
for(const path of process.argv.slice(2)){
 const r=new Replay(fs.readFileSync(path));while(!r.step(256)){};
 const meta=JSON.parse(r.metadata()),rows=JSON.parse(r.protocol_user_metadata()),events=JSON.parse(r.events());
 const names=['NVGToggle','FlashBat','Flashlight','Train','HideWeapon'];
 const relevant=rows.filter(e=>names.includes(e.message));const count=Object.fromEntries(names.map(n=>[n,relevant.filter(e=>e.message===n).length]));
 assert.deepEqual(count, meta.hltv?{NVGToggle:0,FlashBat:2,Flashlight:0,Train:9,HideWeapon:1}:path.includes('kz')?{NVGToggle:2,FlashBat:2,Flashlight:0,Train:3,HideWeapon:0}:{NVGToggle:0,FlashBat:1,Flashlight:0,Train:2,HideWeapon:1});
 assert(relevant.every(e=>e.slot===(meta.hltv?null:meta.localSlot)));assert(relevant.filter(e=>e.message==='FlashBat').every(e=>e.battery===100));assert(relevant.filter(e=>e.message==='Train').every(e=>e.position===0));
 assert(relevant.filter(e=>e.message==='NVGToggle').every(e=>!e.enabled&&e.value===0));
 const inventory=JSON.parse(r.protocol_inventory());for(const row of relevant){const item=inventory.find(e=>e.id===row.messageKey);assert.equal(item.coverage,'Partial');}
 const t=new HudTimeline(events);if(meta.hltv)assert.deepEqual(t.at(meta.end).localVisuals,{});else assert.equal(t.at(meta.end).localVisuals[meta.localSlot]?.battery,100);
 console.log('PASS recorded local visual metadata',path,count);r.free();
}
