import assert from "node:assert/strict";
import {radarFocus,drawRadarBomb} from "../../src/browser/radar/replay-radar.js";
const w=240,h=200;
let f=radarFocus(null,w,h,[[20,30],[220,170]],0);
const spread=f.zoom;assert(spread<=1);
const cluster=[[165,40],[181,53],[178,48]];
let next=radarFocus(f,w,h,cluster,.1);assert(next.zoom>spread&&next.zoom<2);
for(let time=.2;time<3;time+=.1)next=radarFocus(next,w,h,cluster,time);
assert(next.zoom>2.7);
function assertFit(view,points){for(const [x,y] of points){assert(Math.abs((x-view.x)*view.zoom)<=w/2-24+1e-8);assert(Math.abs((y-view.y)*view.zoom)<=h/2-24+1e-8);}}
assertFit(next,cluster);
const spreadAgain=[...cluster,[10,190]];next=radarFocus(next,w,h,spreadAgain,3.1);assertFit(next,spreadAgain);assert(next.zoom<1.1);
assert.deepEqual(radarFocus(next,w,h,spreadAgain,0),radarFocus(null,w,h,spreadAgain,0));
const c=new Proxy({arcs:0}, {get(o,k){if(k==="arc")return ()=>o.arcs++;return k in o?o[k]:(()=>{});},set(o,k,v){o[k]=v;return true;}});
drawRadarBomb(c,100,100,16,"planted",0);assert.equal(c.arcs,0);
console.log("PASS smooth zoom, immediate safe zoom-out, rewind reset, fixed C4 without rings",spread,next.zoom);
