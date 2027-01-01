import {DirectorTimeline} from "../../src/browser/playback/replay-director.js";
import assert from "node:assert/strict";
const d=new DirectorTimeline([
 {time:0,kind:"START"},{time:1,kind:"STATUS",spectators:100,slots:200,proxies:5},
 {time:2,kind:"EVENT",primary:6,secondary:5},{time:4,kind:"TIMESCALE",source:"svc_timescale",scale:.5},
 {time:5,kind:"EVENT",primary:5,secondary:6},{time:6,kind:"TIMESCALE",source:"svc_timescale",scale:1}
]);
const players=[{slot:5},{slot:6}];
assert(d.available);
assert.equal(d.playerAt(1,players),null);
assert.equal(d.playerAt(2,players),6);
assert.equal(d.playerAt(5,players),5);
assert.equal(d.at(4).scale,.5);assert.equal(d.at(6).scale,1);
assert.equal(d.at(1.5).spectators,100);assert.equal(d.playerAt(4,[{slot:5}]),null);
assert.equal(d.playerAt(2,players),6);console.log("PASS seek-stable recorded director metadata");
assert.equal(d.advance(3.5,1,1),4.25);
assert.equal(d.advance(5.5,2,1),7);
const cuts=new DirectorTimeline([
 {time:10,kind:"CAMERA",origin:[100,200,30],angles:[10,350,0],fov:80,targetOrFlags:0},
 {time:20,kind:"WAYPOINTS",points:[{offset:0,origin:[0,0,10],angles:[0,350,0],fov:90,flags:0},{offset:4,origin:[100,40,30],angles:[0,10,0],fov:100,flags:0}]},
 {time:25,kind:"MODE",mode:4}
]);
assert.deepEqual(cuts.cameraAt(11),{origin:[100,200,30],angles:[10,-10,0],fov:80,source:"recordedDirectorCut"});
assert.deepEqual(cuts.cameraAt(22),{origin:[50,20,20],angles:[0,0,0],fov:95,source:"recordedWaypointsInterpolated"});
assert.equal(cuts.cameraAt(26),null);
assert.deepEqual(cuts.cameraAt(22),cuts.cameraAt(22));
const targeted=new DirectorTimeline([{time:0,kind:"CAMERA",origin:[0,0,17],angles:[0,0,0],fov:90,targetOrFlags:5}]);
assert.deepEqual(targeted.cameraAt(1,[{slot:5,origin:[0,100,0],solid:2}]).angles,[0,90,0]);
console.log("PASS exact recorded camera cut, interpolated synthetic waypoint, scale transition integration");

const selectedTrack=new DirectorTimeline([{time:0,kind:"START"},{time:2,kind:"EVENT",flags:7,primary:1,secondary:2},{time:5,kind:"EVENT",flags:0,primary:3,secondary:0},{time:9,kind:"EVENT",flags:0,primary:4,secondary:0}]);
assert(selectedTrack.hasExplicitTrack(4));assert(!selectedTrack.hasExplicitTrack(10));assert(!new DirectorTimeline([{time:2,kind:"EVENT",flags:7,primary:1,secondary:2}]).hasExplicitTrack(0));assert(cuts.hasExplicitTrack(0));console.log("PASS explicit camera tracks are distinct from generic HLTV highlight events");
