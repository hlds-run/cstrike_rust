import fs from "node:fs";
import assert from "node:assert/strict";
import {createMeasurementWorld,cameraRay,measurementProject,measurementDistance} from "../../src/browser/radar/replay-measurement.js";
const file=process.env.REPLAY_KZ_BSP;
assert(file,"REPLAY_KZ_BSP required");
const world=createMeasurementWorld(fs.readFileSync(file));
assert(world.faceCount>100);
for(const camera of [{origin:[0,0,0],angles:[0,90,0],fov:90},{origin:[100,200,300],angles:[-20,160,0],fov:90,projectionFov:30}]){
 for(const [w,h] of [[1440,900],[390,844],[844,390]])for(const [x,y] of [[w/2,h/2],[w*.8,h*.2],[w*.1,h*.7]]){
  const ray=cameraRay(camera,x,y,w,h),point=camera.origin.map((v,i)=>v+500*ray[i]),back=measurementProject(point,camera,w,h);
  assert(Math.hypot(back[0]-x,back[1]-y)<1e-8);
 }
}
assert.deepEqual(measurementDistance([0,0,0],[3,4,12]),{distance:13,horizontal:5,vertical:12});
let all=[],normal=null;
// Use actual surfaces from the map, including arbitrary angled faces.
for(let x=-2048;x<=2048;x+=256)for(let y=-2048;y<=2048;y+=256){const a=world.ray([x,y,4096],[0,0,-1]);if(a)all.push(a);}
for(const hit of all){
 const origin=hit.point.map((v,i)=>v+hit.normal[i]*50);
 const target=world.ray(origin,hit.normal.map(x=>-x));
 if(!target||Math.abs(target.distance-50)>.01)continue;
 const p=world.perpendicular(origin,target);if(p&&Math.abs(p.distance-50)<.01){normal=p;break;}
}
assert(normal,"real perpendicular static BSP hit");
assert.equal(world.perpendicular(normal.point,normal),null);
assert.throws(()=>createMeasurementWorld(new Uint8Array(20)),/BSP/);
console.log("PASS actual BSP world surface count",world.faceCount,"perpendicular",normal.distance,"units; projection roundtrip, malformed input, distance");
