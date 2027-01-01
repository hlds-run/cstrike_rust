import { initSync, Replay } from "../../src/browser/playback/pkg/cstrike_web.js";
import fs from "node:fs";
import assert from "node:assert/strict";
const fixture=process.argv[2];
if(!fixture)throw Error("Usage: node web/test-effects.mjs /path/to/recording.dem");
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const replay=new Replay(fs.readFileSync(fixture));
while(!replay.step(256)){}
const events=JSON.parse(replay.effect_events()), shots=JSON.parse(replay.client_events());
const shells=events.filter(e=>e.kind==="shell");
const shotIds=new Set(shots.filter(e=>!["awp","scout","m3"].includes(e.weapon)).map(e=>e.slot+":"+e.time));
for(const shell of shells)assert.ok(shotIds.has(shell.slot+":"+shell.time),"shell must correspond to recorded shot");
const event=events.find(e=>e.window>0.1);
if(event){
  const before=JSON.parse(replay.frame(event.time-0.01));
  assert.ok(!before.effects.some(e=>e.time>before.time));
  const inside=JSON.parse(replay.frame(event.time+0.03));
  assert.ok(inside.effects.some(e=>e.time===event.time&&e.kind===event.kind));
  replay.frame(event.time+32);
  assert.deepEqual(JSON.parse(replay.frame(event.time+0.03)).effects,inside.effects);
}
console.log("Recorded replay effects",events.reduce((a,e)=>(a[e.kind]=(a[e.kind]||0)+1,a),{}));
replay.free();
