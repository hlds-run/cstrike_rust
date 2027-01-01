import fs from 'node:fs';import assert from 'node:assert/strict';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {ProtocolFieldIndex} from '../../src/browser/review/replay-protocol-fields.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
for(const file of process.argv.slice(2)){
 const r=new Replay(fs.readFileSync(file));while(!r.step(256)){};const ix=new ProtocolFieldIndex(),inv=JSON.parse(r.protocol_inventory());ix.ingestEvents(JSON.parse(r.protocol_user_metadata()));ix.ingestClient(JSON.parse(r.protocol_client_metadata()));ix.ingestSounds(JSON.parse(r.protocol_sound_metadata()));ix.ingestTemps(JSON.parse(r.protocol_temp_metadata()));ix.ingestDirector(JSON.parse(r.director_events()));for(const id of inv.filter(x=>x.group==='Service').map(x=>Number(x.id)).filter(x=>![6,16,23,29,51,55].includes(x)))ix.ingestServices(JSON.parse(r.protocol_service_metadata(id)));
 const summary={},gaps=[];
 for(const row of inv){let totals={indexed:row.indexed,exact:0,grouped:0,unavailable:0,excluded:0};for(let offset=0;offset<row.indexed;offset+=100){const p=JSON.parse(r.protocol_occurrences(row.group,row.id,offset));const details=p.details??ix.details(row.group,row.id,p);for(const d of details){if(row.coverage==='Excluded'||d.records?.length&&d.records.every(x=>x.fields?.excluded))totals.excluded++;else if(d.match==='indexedOccurrence'||d.match==='storedSnapshot')totals.exact++;else if(d.match==='sameTimestamp')totals.grouped++;else totals.unavailable++;}}
 let s=summary[row.group]??={indexed:0,exact:0,grouped:0,unavailable:0,excluded:0};for(const k of Object.keys(s))s[k]+=totals[k];if(totals.unavailable&&row.coverage==='Partial')gaps.push([row.group,row.name,totals.unavailable,totals.indexed]);
 }
 for(const [group,s] of Object.entries(summary))assert.equal(s.exact+s.grouped+s.unavailable+s.excluded,s.indexed,group);
 console.log(JSON.stringify({file,summary,gaps}));assert.deepEqual(gaps,[], 'all indexed occurrences of known supported types have fields or time-grouped metadata');r.free();
}
