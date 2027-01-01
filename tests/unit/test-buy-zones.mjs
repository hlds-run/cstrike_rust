import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {initSync,map_geometry_with_samples} from '../../src/browser/playback/pkg/cstrike_web.js';import {buyZoneLegend} from '../../src/browser/radar/replay-buy-zones.js';
const dir=process.env.REPLAY_MAPS;if(!dir)throw Error('REPLAY_MAPS required');initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
// Actual stock BSP maps included in the approved catalog. Explicit expected
// brush indices and teams were read independently from the entity lump.
const explicit={de_dust2:{29:'CT',30:'T'},de_train:{7:'CT',8:'T',9:'T'},de_aztec:{93:'T',94:'CT'},cs_office:{58:'T',86:'T',126:'T',128:'CT',205:'CT'}};
const fallback={de_nuke:{T:10,CT:10},de_inferno:{T:16,CT:16}};
for(const [name,expected] of Object.entries(explicit)){
 const raw=fs.readFileSync(path.join(dir,name+'.bsp')),map=JSON.parse(map_geometry_with_samples(raw,'[]',0)),d=map.buyZones;assert.equal(d.method,'bspBrush');assert.equal(d.areas.length,Object.keys(expected).length);
 for(const a of d.areas){assert.equal(a.source,'func_buyzone');assert.equal(expected[a.model],a.team);assert.ok(a.footprint.length>0&&a.footprint.every(p=>p.length>=3&&p.every(q=>q.length===2&&q.every(Number.isFinite))));assert.equal(a.radius,undefined);}
 assert.equal(buyZoneLegend(d),'Buy zones · map BSP');console.log(name,map.mapCrc,d.method,d.areas.map(a=>[a.model,a.team,a.footprint.length]));
}
for(const [name,expected] of Object.entries(fallback)){
 const raw=fs.readFileSync(path.join(dir,name+'.bsp')),map=JSON.parse(map_geometry_with_samples(raw,'[]',0)),d=map.buyZones;assert.equal(d.method,'stockSpawnRadiusProjection');assert.equal(d.radius,200);assert.equal(d.areas.length,expected.T+expected.CT);
 for(const [team,n] of Object.entries(expected))assert.equal(d.areas.filter(a=>a.team===team).length,n);
 for(const a of d.areas){assert.equal(a.source,'stockSpawnRadiusProjection');assert.equal(a.radius,200);assert.ok(a.origin.length===3&&a.origin.every(Number.isFinite));assert.equal(a.footprint,undefined);}
 assert.match(buyZoneLegend(d),/projected 200u spawn radius/);console.log(name,map.mapCrc,d.method,d.areas.length);
}
console.log('PASS exact map brush/team geometry and documented stock fallback projection');
