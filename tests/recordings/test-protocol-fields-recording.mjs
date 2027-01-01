import fs from 'node:fs'; import assert from 'node:assert/strict'; import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js'; import {ProtocolFieldIndex} from '../../src/browser/review/replay-protocol-fields.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){}
const ix=new ProtocolFieldIndex(),users=JSON.parse(r.protocol_user_metadata()),client=JSON.parse(r.protocol_client_metadata()),sounds=JSON.parse(r.protocol_sound_metadata()),temps=JSON.parse(r.protocol_temp_metadata()),director=JSON.parse(r.director_events());
ix.ingestEvents(users);ix.ingestClient(client);ix.ingestSounds(sounds);ix.ingestTemps(temps);ix.ingestDirector(director);
for(const id of [3,7,11,12,13,17,21,39,40,41,43,44])ix.ingestServices(JSON.parse(r.protocol_service_metadata(id)));
const rows=JSON.parse(r.protocol_inventory());
function inspect(name,group,offset=0){
  const row=rows.find(e=>e.name===name&&e.group===group);assert(row,name);
  const page=JSON.parse(r.protocol_occurrences(row.group,row.id,offset)),details=ix.details(row.group,row.id,page);
  return {row,page,details};
}
for(const [name,group,expected] of [
 ['DeathMsg','User',251],['RoundTime','User',103],['Location','User',15],['ReloadSound','User',42],
 ['ClCorpse','User',235],['Brass','User',204],['ScreenFade','User',1],['TE_SMOKE','Temp entity',298],
 ['TE_SPARKS','Temp entity',4699],['TE_BLOODSPRITE','Temp entity',248],['EVENT','Director',573],['STATUS','Director',186],
 ['svc_timescale','Service',63],['svc_sound','Service',30882],['events/ak47.sc','Client event',1572]
]){
  const {row,details}=inspect(name,group);assert.equal(row.count,expected);assert(details.every(d=>d.match==='indexedOccurrence'),name);
}
for(const [id,count] of [[7,28176],[11,1],[12,64],[13,430],[39,82],[40,1],[41,28174],[43,1],[44,1]]){
  const row=rows.find(e=>e.group==='Service'&&String(e.id)===String(id));assert(row,id);assert.equal(row.count,count);
  const page=JSON.parse(r.protocol_occurrences('Service',String(id),0));assert(ix.details('Service',String(id),page).every(d=>d.match==='indexedOccurrence'),id);
}
const server=inspect('svc_serverinfo','Service').details[0].records[0].fields;assert.equal(server.mapCrc,1159425449);assert.equal(server.map,'maps/de_dust2.bsp');assert.equal(server.privateFieldsOmitted,true);
const delta=inspect('svc_deltapacketentities','Service').details[0].records[0].fields;assert.equal(delta.entityCount,47);assert.equal(delta.deltaSequenceByte,14);
assert.equal(inspect('svc_updateuserinfo','Service').details[0].records[0].fields.privateFieldsOmitted,true);
const death=inspect('DeathMsg','User');assert.deepEqual(death.details[0].records[0].fields,{headshot:true,killer:6,message:'DeathMsg',payloadBytes:8,victim:10,weapon:'ak47'});
const excluded=inspect('SayText','User');assert(excluded.details.every(d=>d.records.length===0));
const flash=inspect('ScreenFade','User');assert.equal(flash.details[0].records[0].fields.slot,null);
const directorExcluded=inspect('MESSAGE','Director');assert(directorExcluded.details.every(d=>d.records.every(r=>r.fields.excluded===true)));
const pings=inspect('svc_pings','Service');assert(pings.details.every(d=>d.match==='indexedOccurrence'&&d.records[0].fields.originalPacket));
const sparks=inspect('TE_SPARKS','Temp entity',100);assert(sparks.details.every(d=>d.match==='indexedOccurrence'));
assert.equal(sparks.page.offset,100);assert.equal(sparks.details.length,100);
console.log('PASS actual original packet metadata', {users:users.length,client:client.length,sounds:sounds.length,temps:temps.length,director:director.length});
console.log('Exact first death',death.page.times[0],death.details[0].records[0].fields);
console.log('Exact first client event',inspect('events/ak47.sc','Client event').details[0].records[0].fields);
r.free();
if(process.env.REPLAY_POV){
  const pov=new Replay(fs.readFileSync(process.env.REPLAY_POV));while(!pov.step(256)){}
  const local=JSON.parse(pov.protocol_service_metadata(15));assert.equal(local.length,737);assert(local.every(e=>e.privateFieldsOmitted));assert(local.some(e=>e.health===100));
  pov.free();console.log('PASS actual local POV clientdata',local.length);
}
