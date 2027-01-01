import assert from "node:assert/strict";
import fs from "node:fs";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline,buildBombTimeline,collectPlantEvidence} from "../../src/browser/hud/replay-hud.js";
import {withPlantKeypadSounds,prepareEffects,stereoGain,isKeypadEffect,readWavInfo} from "../../src/browser/audio/replay-audio.js";
const a={kind:"plant",slot:7,start:10,end:13,confirmed:true,source:"recorded C4 animation (estimated start)"},index={actions:[a],phases:[{time:13,origin:[1,2,3]}]};
const synthetic=withPlantKeypadSounds([],index);
assert.equal(synthetic.length,7);
assert.deepEqual(synthetic.map(x=>Math.round((x.time-a.start)*33)),[39,47,54,62,70,78,84]);
assert(synthetic.every(x=>x.time<13&&x.channel===0&&x.pitch===100&&x.estimated&&x.source==="reconstructedPlantAnimation"));
assert.deepEqual(stereoGain(synthetic[0],{slot:7,origin:[1,2,3]}),[1,1]);
assert.deepEqual(stereoGain(synthetic[0],{slot:8,origin:[1,2,3]}),[0,0]);
assert.deepEqual(prepareEffects(synthetic).events.map(x=>x.endAt),Array(7).fill(null));
const native={...synthetic[0],source:"recorded",time:11.2};assert.deepEqual(withPlantKeypadSounds([native],index),[native]);
assert.deepEqual(withPlantKeypadSounds([], {...index,actions:[{...a,confirmed:false}]}),[]);
assert.deepEqual(withPlantKeypadSounds([], {...index,actions:[{...a,start:11.5}]}),[]);
assert.deepEqual(withPlantKeypadSounds([], {...index,phases:[]}),[]);
const mdl=process.env.C4_MDL,wav=process.env.C4_WAV;
if(mdl){
  const b=fs.readFileSync(mdl),seq=b.readInt32LE(168)+3*176;
  assert.equal(b.toString("ascii",seq,seq+11),"pressbutton");assert.equal(b.readFloatLE(seq+32),33);
  const eventCount=b.readInt32LE(seq+48),eventOffset=b.readInt32LE(seq+52),frames=[];
  for(let i=0;i<eventCount;i++){
    const at=eventOffset+i*76;if(b.readInt32LE(at+4)===5004&&b.toString("ascii",at+12,at+76).split("\0")[0]==="weapons/c4_click.wav")frames.push(b.readInt32LE(at));
  }
  assert.deepEqual(frames,synthetic.map(x=>Math.round((x.time-a.start)*33)));
}
if(wav){const b=fs.readFileSync(wav);assert(readWavInfo(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)));assert.equal(b.length,3167);}
console.log("PASS stock model sequence timing, native priority, playback camera isolation, incomplete plants excluded");
initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
for(const f of process.argv.slice(2)){
  const r=new Replay(fs.readFileSync(f));while(!r.step(1024)){}
  const meta=JSON.parse(r.metadata()),e=JSON.parse(r.events()),raw=JSON.parse(r.sound_events()),h=new HudTimeline(e),evidence=collectPlantEvidence(e,t=>JSON.parse(r.frame(Math.max(meta.start,t)))),idx=buildBombTimeline(h,raw,evidence);
  const recovered=withPlantKeypadSounds(raw,idx).filter(x=>x.source==="reconstructedPlantAnimation");
  const starts=idx.actions.filter(x=>x.kind==="plant"&&x.end-x.start>=2.7&&x.end-x.start<=3.4);
  assert(starts.length>0&&recovered.length===starts.length*7);
  assert.equal(raw.filter(e=>isKeypadEffect(e.path)).length,0);
  for(const a of starts){const cues=recovered.filter(x=>x.entity===a.slot&&x.time>=a.start&&x.time<a.end);assert.equal(cues.length,7);}
  console.log("PASS real",f,"frames",meta.frames,"plants",starts.length,"keypad cues",recovered.length,"first",recovered[0]);r.free();
}
