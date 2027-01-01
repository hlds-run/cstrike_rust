import assert from "node:assert/strict";
import {stepTime,preciseClock,speedLabel} from "../../src/browser/playback/replay-time.js";
const times=[0,.1,.2,.29,.45,.8,1];
const adjacent=(t,d)=>d>0?(times.find(x=>x>t+.00001)??times.at(-1)):(times.findLast(x=>x<t-.00001)??times[0]);
const step=(t,d,r,hold=null)=>stepTime(t,d,r,adjacent,0,1,hold);
const close=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
assert.equal(preciseClock(59.9998),"01:00.000");assert.equal(preciseClock(123.456),"02:03.456");assert.equal(speedLabel(.125),"1/8");
let t=.1;for(let i=1;i<=8;i++){t=step(t,1,.125);close(t,.1+i*.0125);}
for(let i=1;i<=8;i++){t=step(t,-1,.125);close(t,.2-i*.0125);}
close(step(.1,1,1),.2);close(step(.2,-1,1),.1);close(step(.2,1,.5),.245);close(step(.29,-1,.5),.245);
close(step(.45,1,.125),.8); // gap too large to interpolate
close(step(.8,1,8),1);close(step(1,1,.125),1);close(step(0,-1,.125),0);
close(step(.1,1,1.5),.245);close(step(.1,1,.125,.016),.102);
close(step(.2,-1,.125,.016),.198);close(step(.2,1,8,1),.6); // stall capped
console.log("PASS exact samples, variable intervals, reversible eighth-frame steps, bounded held playback and precision labels");
