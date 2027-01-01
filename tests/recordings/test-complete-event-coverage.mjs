import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {ProtocolFieldIndex} from '../../src/browser/review/replay-protocol-fields.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const userNames=['InitHUD','ViewMode','GameMode','MOTD','StatusValue','StatusText','AllowSpec','ForceCam','ShadowIdx','ADStop','Geiger','ShowMenu'];
for(const file of process.argv.slice(2)){
 const replay=new Replay(fs.readFileSync(file));while(!replay.step(256)){};const meta=JSON.parse(replay.metadata()),inventory=JSON.parse(replay.protocol_inventory());assert.equal(inventory.filter(r=>r.coverage==='Counted').length,0,'Every type in the pinned recording should have at least numeric metadata or an explicit exclusion');
 const ix=new ProtocolFieldIndex(),users=JSON.parse(replay.protocol_user_metadata());ix.ingestEvents(users);ix.ingestTemps(JSON.parse(replay.protocol_temp_metadata()));for(const id of [1,15,22,25,45,54])ix.ingestServices(JSON.parse(replay.protocol_service_metadata(id)));
 const newRows=inventory.filter(r=>r.group==='User'&&userNames.includes(r.name)||r.group==='Service'&&[1,15,22,25,45,54].includes(Number(r.id))||r.group==='Temp entity'&&r.id==='125');let records=0;
 for(const row of newRows){assert.equal(row.coverage,'Partial');for(let offset=0;offset<row.indexed;offset+=100){const p=JSON.parse(replay.protocol_occurrences(row.group,row.id,offset)),details=ix.details(row.group,row.id,p);assert(details.length>0);for(const d of details){assert.equal(d.match,'indexedOccurrence',row.name);const f=d.records[0].fields;assert(f.payloadBytes>=0);records++;}}}
 const byName=n=>users.filter(e=>e.message===n),service=id=>JSON.parse(replay.protocol_service_metadata(id));
 const baseline=service(22);assert.equal(baseline.length,1);assert.equal(baseline[0].entityBaselineCount,meta.hltv?58:file.includes('kz')?146:101);assert.equal(baseline[0].instancedBaselineCount,0);assert.equal(baseline[0].decodedSummaryOnly,true);
 if(meta.hltv){const markers=service(15);assert.equal(markers.length,28175);assert(markers.every(e=>e.hltvNoPayload&&e.payloadBytes===0&&e.recipientSlot===null&&e.clientReceiptAvailable===false&&!('health'in e)));}
 else assert(service(15).every(e=>e.clientReceiptAvailable&&!e.hltvNoPayload));
 assert.equal(byName('TextMsg').length,meta.hltv?121:file.includes('kz')?188:0);assert(byName('TextMsg').filter(e=>e.textExcluded).every(e=>!('roundOutcomeToken'in e)&&!('text'in e)));
 assert.equal(service(25)[0].signonNumber,1);assert.equal(service(54)[0].cheats,false);assert.equal(service(54)[0].fallbackDirectoryOmitted,true);
 if(meta.hltv){
  assert.equal(byName('MOTD').length,14);assert.equal(byName('MOTD').filter(e=>e.lastChunk).length,1);assert(byName('MOTD').every(e=>e.textExcluded&&!('text'in e)&&e.slot===null));
  assert.equal(byName('StatusValue').length,6);assert.deepEqual([byName('StatusValue')[0].statusIndex,byName('StatusValue')[0].value],[1,2]);assert.equal(byName('StatusText')[0].lineIndex,0);assert.equal(byName('StatusText')[0].textExcluded,true);
  assert.deepEqual(['camera','chase','fade'].map(k=>byName('ForceCam')[0][k]),[1,1,1]);assert.equal(byName('ShadowIdx')[0].modelIndex,195);assert.equal(byName('GameMode')[0].teamplay,true);assert.equal(byName('AllowSpec')[0].allowSpectators,true);assert.equal(byName('ServerName').length,0);assert.equal(JSON.parse(replay.protocol_temp_metadata()).filter(e=>e.tempType===125).length,227);
 }else if(file.includes('kz')){
  const menu=byName('ShowMenu')[0];assert.deepEqual([menu.validSlots,menu.displaySeconds,menu.needMore,menu.payloadBytes],[519,-1,false,114]);assert.equal(menu.textExcluded,true);assert(!('text'in menu));assert.equal(byName('Geiger')[0].range,1000);assert.equal(byName('ADStop').length,3);assert.equal(byName('HudTextArgs').length,0);assert.equal(service(45)[0].spawnCount,3);assert.equal(service(1).length,96);
 }else{assert.equal(service(45)[0].spawnCount,1);assert.equal(service(1).length,8);assert.equal(byName('ADStop').length,1);assert.equal(byName('InitHUD')[0].slot,meta.localSlot);}
 if(!meta.hltv){const local=inventory.find(e=>e.group==='Demo record'&&e.id==='6');assert.equal(local.coverage,'Partial');const p=JSON.parse(replay.protocol_occurrences('Demo record','6',0));assert.equal(p.count,file.includes('kz')?9:10);assert(p.details.every(d=>d.match==='indexedOccurrence'&&d.records[0].fields.arguments));assert(p.details.every(d=>d.records[0].notes[0].includes('not a network playback timestamp')));}
 // Every original user type that can contain private text content is excluded
 // or has only numeric fields. The original byte length is not text content.
 for(const r of inventory.filter(r=>r.group==='User'&&['ServerName','HudTextArgs'].includes(r.name)))assert.equal(r.coverage,'Excluded');
 console.log('PASS actual remaining safe fields and precise timestamps',file,{types:inventory.length,newlyCheckedOccurrences:records,countedOnly:0});replay.free();
}
