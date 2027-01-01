import assert from "node:assert/strict";
import {soundRangeReceipt,SoundRadarIndex,distanceOnlyGain,drawSoundRadarRanges} from "../../src/browser/radar/replay-sound-radar.js";
import {stereoGain} from "../../src/browser/audio/replay-audio.js";
const e={time:1,kind:"sound",serviceId:6,path:"sound/player/pl_step1.wav",channel:4,entity:2,origin:[100,200,30],pitch:100,attenuation:.8,volume:.5,flags:0,static:false};
const r=soundRangeReceipt(e);
assert.equal(r.radius,1250);
assert.equal(r.category,"movement");
assert.equal(r.source,"packet");
for(const offset of [0,625,1250,1300]){
  const pos=[100,200+offset,30],g=stereoGain(e,{slot:1,origin:pos,angles:[0,0,0]});
  assert.equal(distanceOnlyGain(r,pos),(g[0]+g[1])/2);
}
assert(distanceOnlyGain(r,[0,0,0])>0);
assert.equal(distanceOnlyGain(r,[100,200,1280]),0,"distance in 3D, not just map projection");
assert.equal(soundRangeReceipt({...e,attenuation:0}),null);
for(const invalid of [{origin:[0,0,0]},{origin:[0,NaN,0]},{origin:[100,200]},{volume:0},{volume:2},{pitch:0},{flags:64},{flags:128},{flags:32},{kind:"stop"},{static:true},{path:"sound/radio/ct_fireinhole.wav"},{path:"sound/buttons/blip1.wav"},{path:"sound/ambience/dog6.wav"},{path:"sound/music/song.wav"},{path:"https://example.com/sound/player/pl_step1.wav"},{serviceId:undefined,source:"recordedLocal"},{serviceId:undefined,source:"recordedReload"},{serviceId:undefined,source:"reconstructedPlantAnimation"},{serviceId:undefined,source:"clientEvent",eventProvenance:"recordedLocalPrediction",path:"sound/weapons/ak47-1.wav"}])
 assert.equal(soundRangeReceipt({...e,...invalid}),null,JSON.stringify(invalid));
const shot={...e,time:1.5,serviceId:undefined,source:"clientEvent",path:"sound/weapons/ak47-1.wav",attenuation:.4,volume:1};
assert.equal(soundRangeReceipt(shot).radius,2500);
assert.equal(soundRangeReceipt(shot).source,"recordedScript");
const idx=new SoundRadarIndex([shot,e,e]);
assert.equal(idx.at(.9).length,0,"not before recorded time");
assert.equal(idx.at(1.49).length,1,"deduplicate exact duplicate");
assert.equal(idx.at(1.75).length,2);
assert.equal(idx.at(1.75,1.4).length,1,"new round removes old sound reach");
assert.equal(idx.at(2.5).length,0,"one second lookback incl rewind");
assert.deepEqual(idx.at(1.75),idx.at(1.75),"deterministic paused frames");
const many=new SoundRadarIndex(Array.from({length:400},(_,i)=>({...e,time:.7+i/2000,entity:i,origin:[100+i,200,30]})));
assert.equal(many.at(1).length,16,"bounded clutter on dense events");
const drawn=[];
const mock={save(){},restore(){},beginPath(){},ellipse(...a){drawn.push(["ellipse",a]);},arc(...a){drawn.push(["arc",a]);},setLineDash(a){drawn.push(["dash",a]);},stroke(){},fill(){}};
drawSoundRadarRanges(mock,([x,y])=>[x/10,300-y/10],idx.at(1.75),400,400,true);
assert.equal(drawn.filter(e=>e[0]==="ellipse").length,2);
assert.deepEqual(drawn[0],["ellipse",[10,280,125,125,0,0,Math.PI*2]]);
assert(drawn.some(e=>e[0]==="dash"&&e[1][0]===1),"distinguish event-derived sound");
if(process.env.REPLAY_DEMO&&process.env.REPLAY_PKG){
  const fs=await import("node:fs"),{pathToFileURL}=await import("node:url");
  const pkg=process.env.REPLAY_PKG,{initSync,Replay}=await import(pathToFileURL(pkg+"/cstrike_web.js"));
  initSync({module:fs.readFileSync(pkg+"/cstrike_web_bg.wasm")});
  for(const file of process.env.REPLAY_DEMO.split(":")){
    const r=new Replay(fs.readFileSync(file));while(!r.step(256)){}
    const sounds=JSON.parse(r.sound_events()),index=new SoundRadarIndex(sounds);
    assert(index.events.some(e=>e.source==="packet"&&e.category==="movement"));
    const shot=index.events.find(e=>e.source==="recordedScript");
    assert(shot&&index.at(shot.time).some(e=>e.time===shot.time&&e.source==="recordedScript"));
    assert(index.at(shot.time,shot.time+.01).length===0);
    for(const cue of index.at(shot.time))assert(sounds.some(e=>e.path===cue.path&&e.time===cue.time&&e.origin.every((v,i)=>v===cue.origin[i])&&e.attenuation===cue.attenuation),"not invented or shifted");
    assert(index.events.every(e=>!e.path.includes("radio")&&!e.path.includes("ambience")));
    console.log("Recorded",file.split("/").at(-1),index.events.length,"positional cues,",index.events.filter(e=>e.source==="recordedScript").length,"script sounds | first script",shot.time,shot.path,"max range",shot.radius);
    r.free();
  }
}
console.log("PASS sound reach: native attenuation, no radio/UI/ambient or local-only events, bounded deterministic range, known gun events, exact projection");
