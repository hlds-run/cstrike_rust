import assert from "node:assert/strict";
import {ReplayAudio,voiceCategory,isAnnouncementEffect} from "../../src/browser/audio/replay-audio.js";
const fire="sound/radio/ct_fireinhole.wav",win="sound/radio/ctwin.wav",planted="sound/radio/bombpl.wav",foot="sound/player/pl_step1.wav",shot="sound/weapons/ak47-1.wav";
assert.equal(voiceCategory(fire),"radio");
assert.equal(voiceCategory(win),"announcements");
assert.equal(voiceCategory(foot),null);
for(const n of ["bombpl","bombdef","terwin","rounddraw","rescued","hosdown","vip","blow","elim"])assert(isAnnouncementEffect("sound/radio/"+n+".wav"));
assert(!isAnnouncementEffect("sound/radio/clear.wav"));
const param=()=>({value:0,setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){}});
const node=()=>({connect(){},disconnect(){}});
const gain=()=>({...node(),gain:param()});
const sample={buffer:{duration:2,sampleRate:48000},bits:16,loop:null,cost:10};
const event=(path,time,i=1)=>({kind:"sound",path,time,entity:i,sender:i,channel:2,source:voiceCategory(path)?"recordedRadio":"recordedLocal",pitch:100,volume:1,attenuation:0,origin:[0,0,0],static:false,flags:0});
function mixer(raw){
  const starts=[],reports=[],a=new ReplayAudio(s=>reports.push(s));
  a.setEvents(raw,1);
  a.manifest={files:Object.fromEntries([fire,win,planted,foot,shot].map(path=>[path,{bytes:100}]))};
  a.context={currentTime:10,state:"running",sampleRate:48000,createGain:gain,createChannelMerger:node,createBufferSource(){return {...node(),playbackRate:param(),start(at){this.at=at;starts.push(this);},stop(at){this.stopped=at;}};}};
  a.master=gain();a.updateListener({slot:1,origin:[0,0,0],angles:[0,0,0]},new Map());
  for(const path of [fire,win,planted,foot,shot])a.cache.set(path,sample);
  a.countAvailable();
  return {a,starts,reports,last:()=>reports.at(-1),paths:()=>[...a.voices].map(v=>v.event.path)};
}
{
  const {a,last,paths}=mixer([event(fire,1),event(win,1.05,2),event(foot,1.1,3),event(fire,1.2,4),event(planted,1.3,5),event(shot,1.4,6),event(fire,1.5,7)]);
  a.schedule(1.1,1,1);
  assert.deepEqual(paths(),[fire,win,foot]);
  const activeFire=[...a.voices][0],activeWin=[...a.voices][1],activeFoot=[...a.voices][2];
  const cursor=a.cursor;
  a.setRadioEnabled(false);
  assert.equal(activeFire.source.stopped,10);
  assert.equal(activeWin.source.stopped,undefined);
  assert.equal(activeFoot.source.stopped,undefined);
  assert.equal(a.cursor,cursor,"do not reset other channels");
  assert.deepEqual(paths(),[win,foot]);
  assert.equal(last().radioEnabled,false);assert.equal(last().announcementsEnabled,true);
  a.schedule(1.3,1,1);
  assert.deepEqual(paths(),[win,foot,planted]);
  a.setAnnouncementsEnabled(false);
  assert.deepEqual(paths(),[foot]);assert.equal(activeWin.source.stopped,10);
  a.setRadioEnabled(true);
  a.schedule(1.5,1,1);
  assert.deepEqual(paths(),[foot,shot,fire]);
  a.stop(1);a.schedule(1.1,1,1);
  assert(!paths().includes(win)&&paths().includes(fire)&&paths().includes(foot),"settings survive seeks");
}
{
  const {a,starts}=mixer([event(fire,1),event(win,1.05,2),event(foot,1.1,3)]);
  a.cache.delete(fire);
  let resolveFire;const pending=new Promise(r=>resolveFire=r);
  a.pending.set(fire,pending);const get=a.get.bind(a);a.get=path=>path===fire?pending:get(path);
  a.schedule(1.1,1,1);
  assert.equal(starts.length,2);
  a.setRadioEnabled(false);a.setRadioEnabled(true);
  resolveFire(sample);await new Promise(r=>setImmediate(r));
  assert.equal(starts.length,2,"a rapid toggle must not resurrect stale async play");
}
{
  const {a}=mixer([event(fire,1),event(win,1.1,2),event(foot,1.2,3)]);
  a.cache.clear();a.setRadioEnabled(false);a.setAnnouncementsEnabled(false);
  const requested=[];a.get=path=>{requested.push(path);return Promise.resolve(null);};
  a.prefetch(1);assert.deepEqual(requested,[foot],"muted categories should not enter the warmup queue");
}
// Optional real recordings: feed their actual decoded cues through the same
// scheduler (mock clock only; no external or fabricated audio samples).
if(process.env.REPLAY_DEMO&&process.env.REPLAY_PKG){
  const fs=await import("node:fs"),{pathToFileURL}=await import("node:url");
  const pkg=process.env.REPLAY_PKG,{initSync,Replay}=await import(pathToFileURL(pkg+"/cstrike_web.js"));
  initSync({module:fs.readFileSync(pkg+"/cstrike_web_bg.wasm")});
  for(const file of process.env.REPLAY_DEMO.split(":")){
    const r=new Replay(fs.readFileSync(file));while(!r.step(256)){}
    const sounds=JSON.parse(r.sound_events()),ann=sounds.filter(e=>voiceCategory(e.path)==="announcements"),rad=sounds.filter(e=>voiceCategory(e.path)==="radio");
    for(const category of ["radio","announcements"]){
      const recorded=category==="radio"?rad:ann;
      if(!recorded.length)continue;
      const at=recorded.find(e=>e.pitch>0)?.time;if(!Number.isFinite(at))continue;
      const window=sounds.filter(e=>e.time>=at&&e.time<=at+0.1);
      const {a}=mixer(window);a.setEvents(window,at);a.manifest={files:Object.fromEntries(window.filter(e=>e.path).map(e=>[e.path,{bytes:100}]))};
      for(const path of Object.keys(a.manifest.files))a.cache.set(path,sample);
      if(category==="radio")a.setRadioEnabled(false);else a.setAnnouncementsEnabled(false);
      a.schedule(at+0.1,1,at);
      assert([...a.voices].every(v=>voiceCategory(v.event.path)!==category));
      console.log("Recorded",category,recorded.length,"cues, scheduler muted at",at);
    }
    r.free();
  }
}
console.log("PASS independent radio and objective/round announcement controls, current and queued sound cutoff, pending decode invalidation, no stale restart, seek persistence and prefetch");
