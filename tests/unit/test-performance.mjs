import assert from "node:assert/strict";
import {summarizeFrameTimes} from "../../src/browser/ui/replay-performance.js";
assert.deepEqual(summarizeFrameTimes([],1000/60),{fps:null,mean:null,slowest1:null,late:0,count:0});
assert.deepEqual(summarizeFrameTimes([10,10,10,30,NaN,-1],10),{fps:1000/15,mean:15,slowest1:30,late:1,count:4});
const times=Array(200).fill(10);times[12]=80;times[110]=40;
assert.equal(summarizeFrameTimes(times,10).slowest1,60);
assert.equal(summarizeFrameTimes(times,10).late,2);
console.log("PASS bounded frame interval math, slowest 1%, late threshold, no fabricated samples");
