import assert from "node:assert/strict";
import fs from "node:fs";
import {ReplayAudio,isMovementEffect,movementMix,movementPhaseOffset,readWavInfo} from "../../src/browser/audio/replay-audio.js";
const step="sound/player/pl_step1.wav",other="sound/player/pl_step2.wav",ladder="sound/player/pl_ladder3.wav",explosion="sound/weapons/explode3.wav";
assert(isMovementEffect(step)&&isMovementEffect(ladder)&&!isMovementEffect(explosion)&&!isMovementEffect("sound/player/unknown.wav"));
const makeParam=()=>({value:0,events:[],setValueAtTime(v,t){this.events.push(["set",v,t]);},setTargetAtTime(v,t,d){this.events.push(["target",v,t,d]);},linearRampToValueAtTime(v,t){this.events.push(["ramp",v,t]);}});
const node=()=>({destinations:[],connect(dest){this.destinations.push(dest);},disconnect(){}}),gain=()=>({...node(),gain:makeParam()});
const mock={currentTime:10,createGain:gain,createBiquadFilter:()=>({...node(),gain:makeParam(),frequency:makeParam(),Q:makeParam()})};
const target=node(),mix=movementMix(mock,target,"enhanced");
assert.equal(mix.low.type,"lowshelf");assert.equal(mix.low.frequency.value,320);assert.equal(mix.low.gain.value,-3);
assert.equal(mix.presence.type,"peaking");assert.equal(mix.presence.frequency.value,1500);assert.equal(mix.presence.gain.value,5);
assert.equal(mix.input.gain.value,Math.pow(10,1/20));
assert.deepEqual(mix.input.destinations,[mix.low]);assert.deepEqual(mix.low.destinations,[mix.presence]);assert.deepEqual(mix.presence.destinations,[target]);
mix.set("classic");assert.deepEqual([mix.input.gain.value,mix.low.gain.value,mix.presence.gain.value],[1,0,0]);
const base={kind:"sound",time:1,entity:2,channel:4,origin:[0,0,0],path:step,volume:.5,attenuation:.8,pitch:100,flags:3,static:false};
const replay=new ReplayAudio();replay.setEvents([base,{...base,entity:3},{...base,entity:9},{...base,time:1.02,path:other}],1);
replay.manifest={files:{[step]:{bytes:100},[other]:{bytes:100}}};replay.countAvailable();
const started=[];
replay.context={...mock,state:"running",sampleRate:48000,createBufferSource(){let s={...node(),playbackRate:makeParam(),start(at,offset){this.at=at;this.offset=offset;started.push(this);},stop(at){this.stopAt=at;}};return s;},createChannelMerger:node};
replay.master=gain();replay.movement=movementMix(replay.context,replay.master,"enhanced");
replay.updateListener({slot:9,origin:[0,0,0],angles:[0,0,0]},new Map());
for(const path of [step,other])replay.cache.set(path,{buffer:{duration:.266,sampleRate:48000},bits:8,loop:null,cost:10});
replay.schedule(1.02,1,1);
assert.equal(started.length,4);
const voices=[...replay.voices],own=voices.find(v=>v.event.entity===9),remote=voices.find(v=>v.event.entity===3);
assert.equal(own.phaseOffset,0);assert.equal(own.source.offset,0);assert.equal(remote.phaseOffset,movementPhaseOffset({...base,entity:3},.266));assert(remote.phaseOffset>0&&remote.phaseOffset<=.1);
assert.equal(remote.source.at,10);assert.equal(remote.source.playbackRate.value,1);
assert.equal(voices[0].source.stopAt,10.02);
const cutoff=voices[0].envelope.gain.events;assert(cutoff.some(e=>e[0]==="ramp"&&e[1]===0&&e[2]===10.02));
assert.equal(own.envelope,null,"on-time own-camera attack is unmodified");
assert(remote.envelope.gain.events.some(e=>e[0]==="ramp"&&e[1]===1&&Math.abs(e[2]-10.0015)<1e-8));
// Saturated raw prefetch must wait, not report a valid short cue missing.
if(process.env.REPLAY_ASSETS){
  const b=fs.readFileSync(process.env.REPLAY_ASSETS+"/"+ladder),wav=b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
  assert.equal(readWavInfo(wav).rate,11025);
  const backlog=new ReplayAudio();backlog.manifest={files:{[ladder]:{bytes:wav.byteLength}}};
  let release,fetches=0;const deferred=new Promise(r=>release=r);
  for(let i=0;i<6;i++)backlog.rawPending.set("pending"+i,deferred);
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>{fetches++;return {ok:true,arrayBuffer:async()=>wav};};
  try{
    const waiting=backlog.getRaw(ladder);
    await new Promise(r=>setImmediate(r));assert.equal(fetches,0);
    backlog.rawPending.delete("pending0");release(null);
    const raw=await waiting;assert(raw&&raw.info.rate===11025);assert.equal(fetches,1);
  }finally{globalThis.fetch=previous;}
}
console.log("PASS movement mix neutral/classic, actual event onset/pitch, own attack, simultaneous remote phase, exact cutoff ramp, bounded raw queue");
