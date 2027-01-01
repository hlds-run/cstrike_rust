import assert from "node:assert/strict";
import {buildReviewMoments,filterReviewMoments} from "../../src/browser/review/replay-review-moments.js";
import {reviewReport,reviewMarkdown,eventReport} from "../../src/browser/review/replay-review-export.js";
import {compareAimReference} from "../../src/browser/review/replay-aim-telemetry.js";
const meta={start:5,end:30,hltv:true,map:"de_dust2",frames:100};
const events=[
 {time:4,kind:"identity",slot:1,userId:17,connected:true},{time:4,kind:"identity",slot:2,userId:18,connected:true},{time:4,kind:"identity",slot:3,userId:19,connected:true},
 {time:4,kind:"team",slot:1,team:"CT"},{time:4,kind:"team",slot:2,team:"TERRORIST"},{time:4,kind:"team",slot:3,team:"TERRORIST"},
 {time:6,kind:"death",killer:1,victim:2,killerName:"Alpha",victimName:"Beta",weapon:"ak47",headshot:true},
 {time:8,kind:"death",killer:1,victim:3,killerName:"Alpha",victimName:"Gamma",weapon:"m4a1",headshot:false},
 {time:9,kind:"identity",slot:1,userId:99,connected:true},{time:9,kind:"team",slot:1,team:"CT"},
 {time:10,kind:"death",killer:1,victim:3,killerName:"New",victimName:"Gamma",weapon:"awp",headshot:true},
 {time:22,kind:"death",killer:1,victim:2,killerName:"New",victimName:"Beta",weapon:"awp",headshot:true}
];
const clientEvents=[{time:5.5,slot:1,fire:true,weapon:"ak47"},{time:5.7,slot:1,fire:false,weapon:"knife"},{time:10.1,slot:1,fire:true,source:"recordedLocalPrediction",weapon:"awp"}];
const rounds=[{start:5,end:15,number:1,result:"CT"},{start:15,end:30,number:2,result:"CT"}];
const bombIndex={phases:[{time:13,end:14,kind:"defused",slot:1}],actions:[{kind:"defuse",start:13.5,end:14,slot:1,confirmed:true}]};
const idx=buildReviewMoments({meta,events,clientEvents,rounds,bombIndex});
const multi=filterReviewMoments(idx,{kind:"multi"});assert.equal(multi.length,1);assert.equal(multi[0].count,2);assert.equal(multi[0].time,6);assert.equal(multi[0].end,8);
assert.equal(filterReviewMoments(idx,{kind:"headshot"}).length,3);
assert.equal(filterReviewMoments(idx,{kind:"fire",actor:"u17:s1"}).length,1);
assert.equal(filterReviewMoments(idx,{kind:"fire",query:"alpha"})[0].label,"Fire · Alpha");
assert.equal(filterReviewMoments(idx,{kind:"kill",round:"1"}).length,1);
assert.equal(filterReviewMoments(idx,{kind:"objective"}).length,3);
assert.equal(filterReviewMoments(idx,{kind:"notable"}).some(r=>r.kind==="fire"),false);
const report=reviewReport(meta,[{elapsed:1,slot:1,name:"Alpha",note:"<test> \n sample"},{elapsed:100,slot:1,note:"outside bounds"}],{loop:{valid:true,a:6,b:9}});
assert.equal(report.moments.length,1);assert.equal(report.moments[0].decoderSeconds,6);assert.equal(report.repeatInterval.startSeconds,1);assert.match(reviewMarkdown(report),/\\<test\\>/);
assert.equal(eventReport(meta,multi).events[0].endElapsedSeconds,3);
const a={identity:"a",source:"recordedModelPose",time:5,angles:[0,179,0]},b={...a,time:5.02,angles:[0,-179,0]};
const delta=compareAimReference(a,b);assert.equal(delta.yaw,2);assert(Math.abs(delta.elapsedMs-20)<1e-8);assert(Math.abs(delta.direction-2)<1e-8);
assert.equal(compareAimReference(a,{...b,identity:"b"}),null);assert.equal(compareAimReference(a,{...b,source:"recordedRefdef"}),null);
console.log("PASS review filters, recorded sources, slot reuse, round boundaries, multikills, isolated exports and aim comparison");

const burstIndex=buildReviewMoments({meta,events,rounds,clientEvents:[5.5,5.6,5.7,5.7,6.1,6.25,6.4].map(time=>({time,slot:1,fire:true,weapon:"ak47",script:"events/ak47.sc"}))});
const bursts=filterReviewMoments(burstIndex,{kind:"burst"});assert.equal(bursts.length,2);assert.deepEqual(bursts.map(b=>b.count),[3,3]);assert(Math.abs(bursts[0].medianIntervalMs-100)<1e-6);
assert.equal(filterReviewMoments(burstIndex,{kind:"notable"}).some(r=>r.kind==="burst"),false);
console.log("PASS burst groups split on recorded gap, duplicate timestamp and source");
