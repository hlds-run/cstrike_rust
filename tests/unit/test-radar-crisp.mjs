import assert from "node:assert/strict";
import {smoothReachableField} from "../../src/browser/radar/replay-radar.js";
// A diagonal stair-step boundary, two elevations, and a disconnected island.
// No smoothing is allowed to create coverage outside the original lattice.
const w=24,h=20,data=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if((x>=3&&x<20&&y>=2&&y<17&&x+y>10)||(x===1&&y===1)){
    const i=4*(y*w+x);data[i]=x<12?40:200;data[i+3]=255;
  }
}
const {a,z}=smoothReachableField(data,w,h,3);
for(let i=0;i<a.length;i++){assert(a[i]<=data[i*4+3]);if(a[i])assert(z[i]>=40&&z[i]<=200);}
assert.equal(a[1*w+1],0,"isolated pixel should not grow");
const index=(x,y)=>y*w+x;
assert.equal(a[index(9,10)],255);
assert.equal(z[index(8,10)],40);
assert.equal(z[index(15,10)],200);
const transition=Array.from({length:6},(_,i)=>z[index(9+i,10)]);
assert(transition.every((x,i)=>i===0||x>transition[i-1]),"steps must blend into monotonic relief");
assert(a[index(3,8)]>0&&a[index(3,8)]<255,"feather only the interior side of boundary");
console.log("PASS conservative boundary and continuous premultiplied elevation",transition);
