import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {HudTimeline,equipmentAt} from '../../src/browser/hud/replay-hud.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
function observed(value,time,frame,packet){return {value,observedTime:time,observedFrame:frame,sourcePacketSequence:packet};}
// Independently follow the receipt's referenced stored base frame; no implicit
// weapon index mapping or chronological state is used. Compare the full event
// stream, including provenance of every inherited known value.
function reference(r,meta){
 const headerRows=JSON.parse(r.protocol_inventory()).find(x=>x.group==='Entity snapshot'),clock=new Map();
 for(let offset=0;offset<headerRows.indexed;offset+=100){for(const detail of JSON.parse(r.protocol_occurrences('Entity snapshot','frames',offset)).details){const f=detail.records[0].fields;if(f.hasRecordedPacketTime&&f.sourceDecodeValid){const key=f.sourcePacketSequence+'|'+Math.fround(f.ingestTime);clock.set(key,clock.has(key)?null:f);}}}
 const receipts=JSON.parse(r.protocol_service_metadata(15)),snapshots=new Map(),output=[];let previous={active:null,inventory:null,weapons:[]},unmatched=0;
 function find(receipt,name){return receipt?.fields.find(f=>f.name===name);}
 for(const row of receipts){const p=JSON.parse(r.protocol_client_receipt(row.clientReceiptIndex)),f=clock.get(p.sourcePacketSequence+'|'+Math.fround(p.time));if(!f){unmatched++;continue;}
  const base=p.deltaSequenceByte!==null?snapshots.get(p.deltaBaseFrame):undefined,state=base?structuredClone(base):{active:null,inventory:null,weapons:[]};
  const observation=v=>observed(v,f.storedTime,f.frameSequence,p.sourcePacketSequence);
  const a=find(p.clientData,'m_iId'),i=find(p.clientData,'weapons');if(a)state.active=a.available&&Number.isInteger(a.value)&&a.value>=0&&a.value<=31?observation(a.value):null;
  if(i){state.inventory=i.available&&Number.isInteger(i.value)?observation(i.value>>>0):null;if(state.inventory)state.weapons=state.weapons.filter(w=>(state.inventory.value&(1<<w.id.value))!==0);}
  for(const entry of p.weapons){let w=state.weapons.find(x=>x.weaponIndex===entry.weaponIndex),id=find(entry.delta,'m_iId'),clip=find(entry.delta,'m_iClip'),reload=find(entry.delta,'m_fInReload');
   if(id){if(!id.available||id.value===0||id.value<0||id.value>31){state.weapons=state.weapons.filter(x=>x.weaponIndex!==entry.weaponIndex);continue;}
    if(!w||w.id.value!==id.value){state.weapons=state.weapons.filter(x=>x.weaponIndex!==entry.weaponIndex);w={weaponIndex:entry.weaponIndex,id:null,clip:null,reloading:null};state.weapons.push(w);}w.id=observation(id.value);
   }
   if(!w)continue;
   if(clip)w.clip=clip.available&&(clip.value===-1||clip.value===255||clip.value>=0&&clip.value<255)?observation(clip.value===-1||clip.value===255?null:clip.value):null;
   if(reload)w.reloading=reload.available&&(reload.value===0||reload.value===1)?observation(Boolean(reload.value)):null;
  }
  state.weapons.sort((a,b)=>a.weaponIndex-b.weaponIndex);
  if(JSON.stringify(state)!==JSON.stringify(previous)){output.push({kind:'localEquipmentSnapshot',slot:meta.localSlot,time:f.storedTime,source:'recorded_client_weapon_delta',sourcePacketSequence:p.sourcePacketSequence,packetTime:p.time,frameSequence:f.frameSequence,deltaBaseFrame:p.deltaBaseFrame,baseResolved:p.deltaSequenceByte===null||!!base,...state});previous=structuredClone(state);}
  snapshots.set(f.frameSequence,state);
 }
 return {output,unmatched};
}
for(const file of process.argv.slice(2)){const r=new Replay(fs.readFileSync(file));while(!r.step(256)){};const meta=JSON.parse(r.metadata()),events=JSON.parse(r.events()),local=JSON.parse(r.local_hud_events());
 if(meta.hltv){assert.deepEqual(local,[]);r.free();console.log('PASS no local equipment events on HLTV');continue;}
 const expected=reference(r,meta);assert.deepEqual(local,expected.output);const h=new HudTimeline([...events,...local]);const at=t=>equipmentAt(h.at(t),meta.localSlot);
 if(file.includes('kz')){
  const initial=local.find(e=>e.active?.value===16);assert.equal(at(initial.time).clip,12);assert.equal(at(initial.time).activeSource,'clientdata_t');assert.equal(at(initial.time).clipSource,'weapon_data_t');assert.deepEqual(at(initial.time).inventory,['usp','knife']);assert.equal(at(initial.time-.001).clip,null);
  const shot=local.find(e=>e.weapons.some(w=>w.id.value===16&&w.clip?.value===11));assert.equal(at(shot.time).clip,11);assert.equal(at(shot.time).clipSource,'weapon_data_t');const hud=events.find(e=>e.kind==='activeWeapon'&&e.clip===11);assert.equal(at(hud.time).clipSource,'CurWeapon');assert.equal(at(hud.time).clip,11);
  const reload=local.find(e=>e.weapons.some(w=>w.id.value===16&&w.reloading?.value===true));assert(reload);assert.equal(at(reload.time).reloading,true);const done=local.find(e=>e.time>reload.time&&e.weapons.some(w=>w.id.value===16&&w.reloading?.value===false));assert(done);assert.equal(at(done.time).reloading,false);assert.equal(at(done.time).clip,12);
  const exit=local.find(e=>e.active?.value===0);assert(exit);assert.equal(at(exit.time).clip,null);assert.deepEqual(at(exit.time).inventory,[]);assert.equal(at(reload.time).reloading,true);assert.equal(at(hud.time).clip,11);
 }else{
  const shot=local.find(e=>e.weapons.some(w=>w.id.value===16&&w.clip?.value===11));assert(shot);assert.equal(at(shot.time-.001).clip,12);assert.equal(at(shot.time).clip,11);assert.equal(at(shot.time).clipSource,'weapon_data_t');const hud=events.find(e=>e.kind==='activeWeapon'&&e.clip===11);assert.equal(at(hud.time).clipSource,'CurWeapon');const knife=events.find(e=>e.kind==='activeWeapon'&&e.weaponId===29);assert.equal(at(knife.time).clip,null);assert.equal(at(knife.time).weaponId,29);assert.equal(at(hud.time).clip,11);
 }
 assert.equal(equipmentAt(h.at(meta.end),2).clip,null);console.log('PASS independently reconstructed local HUD equipment from original packet bases',file,{snapshots:local.length,unmatched:expected.unmatched});r.free();
}
