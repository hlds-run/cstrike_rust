import test from 'node:test';
import assert from 'node:assert/strict';
import {gifFramePlan,createGifCameraTrack} from '../../src/browser/photo/replay-photo-gif.js';
const base={start:5,end:6,min:0,max:50,fps:15,size:640,speed:1,aspect:16/9,loop:true};
test('GIF plan has deterministic timing and preserves viewport aspect',()=>{
 for (const fps of [10,15,20,24,30]){
  const p=gifFramePlan({...base,fps});
  assert.equal(p.frames.length,fps);assert.equal(p.seconds,1);assert.equal(p.width,640);assert.equal(p.height,360);
  assert(p.frames.every((f,i)=>f.time===base.start+i/fps&&f.delay>=30&&f.delay%10===0));assert(p.frames.at(-1).time<base.end);
 }
 const half=gifFramePlan({...base,speed:.5,aspect:9/16,loop:false});assert.equal(half.frames.length,30);assert.equal(half.seconds,2);assert.equal(half.width,360);assert.equal(half.height,640);assert.equal(half.loop,false);
});
test('GIF rejects malformed or oversized work before allocating frames',()=>{
 for(const bad of [{start:-1},{end:51},{end:5},{end:5.001},{fps:0},{size:4000},{aspect:NaN},{speed:0},{end:36},{fps:30,end:35.1},{speed:.25,end:13}]){
  assert.throws(()=>gifFramePlan({...base,...bad}));
 }
 assert.equal(gifFramePlan({...base,end:35,fps:30,size:1920}).frames.length,900);
 const hd=gifFramePlan({...base,size:1920});assert.equal(hd.width,1920);assert.equal(hd.height,1080);
});

const spec={pose:{origin:[-10,0,20],angles:[12,10,3],fov:75},optics:{}};
const anchor={origin:[0,0,0],yaw:0};
test('angle follow rotates offset and camera while preserving pitch, roll, FOV',()=>{
 const track=createGifCameraTrack(spec,anchor,true,0);
 const result=track({origin:[100,100,10],angles:[0,90,0]},.1).pose;
 assert(Math.abs(result.origin[0]-100)<1e-8);assert(Math.abs(result.origin[1]-90)<1e-8);
 assert.deepEqual(result.angles,[12,100,3]);assert.equal(result.origin[2],30);assert.equal(result.fov,75);
 const held=track(null,.1).pose;assert.deepEqual(held,result);
 const translated=createGifCameraTrack(spec,anchor,false,0)({origin:[100,100,10],angles:[0,90,0]},.1).pose;
 assert.deepEqual(translated.origin,[90,100,30]);assert.deepEqual(translated.angles,spec.pose.angles);
});
test('spring uses short angular path and settles deterministically',()=>{
 function sequence(){
  const rig=createGifCameraTrack(spec,{...anchor,yaw:179},true,75);
  rig({origin:[0,0,0],angles:[0,179,0]},1/30);
  const a=rig({origin:[0,0,0],angles:[0,-179,0]},1/30).pose.angles[1];
  assert(a>10&&a<12);
  const b=rig({origin:[0,0,0],angles:[0,-90,0]},1/30).pose.angles[1];
  assert(b>10&&b<101);
  let u;for(let i=0;i<90;i++)u=rig({origin:[0,0,0],angles:[0,-90,0]},1/30).pose.angles[1];
  assert(Math.abs(u-101)<.001);return [a,b,u];
 }
 assert.deepEqual(sequence(),sequence());
});

test("video has exact timestamps, even-sized frames, optional audio and expanded limits",()=>{
 const p=gifFramePlan({...base,format:"mp4",size:3840,aspect:16/9,fps:60,end:50,compression:12,audio:false});
 assert.equal(p.width,3840);assert.equal(p.height,2160);assert.equal(p.frames.length,2700);assert.equal(p.seconds,45);assert.equal(p.bitrate,12000000);assert.equal(p.includeAudio,false);
 const q=gifFramePlan({...base,format:"av1",aspect:9/16,size:1920,fps:24,audio:true});assert.equal(q.width,1080);assert.equal(q.height,1920);assert.equal(q.includeAudio,true);
 assert.throws(()=>gifFramePlan({...base,format:"gif",fps:60}));assert.throws(()=>gifFramePlan({...base,format:"mp4",compression:0}));
});

test("velocity speed ramps map output time into monotonic real demo time",()=>{
 const keys=[{time:5,speed:1},{time:6,speed:2}];
 const p=gifFramePlan({...base,format:"mp4",fps:30,velocity:keys,audio:true});
 assert.equal(p.includeAudio,true);assert.equal(p.frames.length,21);assert.equal(p.frames[0].time,5);
 assert(Math.abs(p.frames[15].time-(5+Math.expm1(.5)))<1e-10);
 assert(p.frames.every((f,i)=>i===0||f.time>p.frames[i-1].time));
 assert.deepEqual(p,gifFramePlan({...base,format:"mp4",fps:30,velocity:keys,audio:true}));
 const q=gifFramePlan({...base,format:"mp4",fps:30,velocity:[{time:5,speed:.5,ease:"hold"},{time:5.5,speed:2}]});
 assert.equal(q.frames.length,38);assert.equal(q.frames[30].time,5.5);
 assert.throws(()=>gifFramePlan({...base,velocity:[{time:5,speed:0}]}));
 assert.throws(()=>gifFramePlan({...base,end:50,velocity:[{time:5,speed:.125}]}));
});
test("smooth velocity envelope is deterministic, monotonic and honors trimmed boundaries",()=>{
 const velocity=[{time:5,speed:.25,ease:"smooth"},{time:6,speed:1}];
 const p=gifFramePlan({...base,format:"mp4",fps:30,velocity});
 assert(p.frames.length>45);assert(p.frames.every((f,i)=>i===0||f.time>p.frames[i-1].time));
 const q=gifFramePlan({...base,start:5.25,end:5.75,format:"mp4",fps:30,velocity});
 assert.equal(q.frames[0].time,5.25);assert(q.frames.at(-1).time<5.75);assert(q.frames.length<p.frames.length);
 assert.deepEqual(q,gifFramePlan({...base,start:5.25,end:5.75,format:"mp4",fps:30,velocity}));
});
