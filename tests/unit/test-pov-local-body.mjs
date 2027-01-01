import fs from "node:fs";import assert from "node:assert/strict";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decode=file=>{const r=new Replay(new Uint8Array(fs.readFileSync(file)));while(!r.step(64)){}return r;};
const replay=decode(process.argv[2]),meta=JSON.parse(replay.metadata());assert.equal(meta.hltv,false);assert.equal(meta.localSlot,1);
const times=[1207.117,1207.127,1207.5,1215,1240];
const records=times.map(t=>JSON.parse(replay.frame(t)));
for(const f of records){const p=f.players.find(p=>p.slot===meta.localSlot);assert(p);assert.equal(p.positionSource,"recordedLocalSimulation");assert.deepEqual(p.origin,f.pov.simulationOrigin);assert.deepEqual(p.velocity,f.pov.simulationVelocity);assert.deepEqual(p.packetOrigin,[0,0,0]);assert(Math.hypot(...p.origin)>500);}
assert.equal(records[0].players.find(p=>p.slot===1).sequence,56);
const dead=JSON.parse(replay.frame(1232));assert.equal(dead.pov.cameraPlayer,4);assert(!dead.players.some(p=>p.slot===1),"zero-origin ghost eliminated while observing another player");const corpse=dead.corpses.find(p=>p.slot===1);assert.deepEqual(corpse.origin,[-606.6640625,-883.3828125,-278.9765625]);assert.notDeepEqual(corpse.origin,dead.pov.simulationOrigin);assert(dead.players.some(p=>p.slot===4));
const preCorpse=JSON.parse(replay.frame(1409.172));assert(!preCorpse.players.some(p=>p.slot===1),"do not draw a dead zero-origin body before a corpse is received");
assert.deepEqual(JSON.parse(replay.frame(times[0])),records[0],"backward seek restores exact local actor");
replay.free();console.log("PASS exact screenshot time, recorded simulated position/velocity, spectator isolation, actual corpse and seek");
if(process.argv[3]){
 const h=decode(process.argv[3]);const m=JSON.parse(h.metadata());assert(m.hltv);const f=JSON.parse(h.frame(178.7));assert(f.players.length);assert(f.players.every(p=>!p.positionSource&&!p.packetOrigin));h.free();console.log("PASS HLTV players retain packet-origin semantics");
}
