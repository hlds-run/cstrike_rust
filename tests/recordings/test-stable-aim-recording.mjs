import {Replay,initSync} from '../../src/browser/playback/pkg/cstrike_web.js';
import {aimHistoryPoints,projectAimDirection} from '../../src/browser/review/replay-aim-history.js';
import fs from 'node:fs';import assert from 'node:assert/strict';
const file=process.env.REPLAY_AK;assert(file);
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});const r=new Replay(fs.readFileSync(file));while(!r.step(4096)){}
const result=(t,stable)=>{const f=JSON.parse(r.frame(t));f.aimHistory={slot:1,...JSON.parse(r.aim_history(t,500,1))};const p=f.pov;assert.equal(p.slot,1);const camera={firstPersonPlayer:1,recorded:true,angles:stable?p.clientAngles:p.angles,fov:p.fov??90,punchSource:stable?'recordedClientAngles':'recordedRefdef'};const h=aimHistoryPoints(f,camera,1,500,stable);assert(h&&h.frameMarks.length>5);return {h,camera,raw:p};};
// The real recording holds the mouse stationary while firing for >1 s.
let maxStable=0,maxOriginal=0;
for(let t=1397.25;t<=1397.78;t+=.025){const a=result(t,true),b=result(t,false);assert(a.raw.usercmd.buttons&1);for(const q of a.h.frameMarks){const pt=projectAimDirection(q.angles,a.camera,1280,720);assert(pt);maxStable=Math.max(maxStable,Math.hypot(pt[0]-640,pt[1]-360));}for(const q of b.h.frameMarks){const pt=projectAimDirection(q.angles,b.camera,1280,720);if(pt)maxOriginal=Math.max(maxOriginal,Math.hypot(pt[0]-640,pt[1]-360));}}
assert(maxStable<.1,{maxStable});assert(maxOriginal>5,{maxOriginal});
// A deliberate pan remains in the trajectory, including genuine sample dots.
const pan=result(1392.879,true);const projected=pan.h.frameMarks.map(q=>projectAimDirection(q.angles,pan.camera,1280,720)).filter(Boolean);assert(projected.some(pt=>Math.hypot(pt[0]-640,pt[1]-360)>10));const original=result(1392.879,false);result(1397.75,true);assert.deepEqual(result(1392.879,true),pan);assert.deepEqual(result(1392.879,false),original);
console.log('PASS actual fixed-aim AK burst: stable dots max deviation',maxStable,'px; original',maxOriginal,'px; deliberate pan and rewind preserved');r.free();
