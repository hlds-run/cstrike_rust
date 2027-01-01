import test from "node:test";
import assert from "node:assert/strict";
import {putCameraKey,sampleCameraPath} from "../../src/browser/photo/replay-photo-keyframes.js";
import {cameraGuideGeometry,cameraGuideEdge,displayGuidePoint} from "../../src/browser/photo/replay-camera-path-overlay.js";
import {warpPhotoUv,PHOTO_DEFAULTS} from "../../src/browser/photo/replay-photo-optics.js";
const spec={pose:{origin:[0,0,0],angles:[0,0,0],fov:90},optics:{...PHOTO_DEFAULTS}};
test("guide samples the exact export path, transform keys only",()=>{
 const tracks={};for(const [t,x,y] of [[1,10,5],[2,50,20],[3,100,30]]){putCameraKey(tracks,"p0",t,x);putCameraKey(tracks,"p1",t,y);}
 putCameraKey(tracks,"exposure",1.5,1);
 const original=JSON.stringify(tracks),g=cameraGuideGeometry(spec,tracks);
 assert.deepEqual(g.keys.map(k=>k.time),[1,2,3]);assert.equal(g.points.length,33);
 assert.deepEqual(g.points[8],sampleCameraPath(spec,tracks,1.5).pose.origin);
 assert.deepEqual(g.points.at(-1),[100,30,0]);assert.equal(JSON.stringify(tracks),original);
});
test("camera guide near-plane and viewport clipping, radial inverse",()=>{
 assert.equal(cameraGuideEdge([-5,0,0],[-2,1,1],spec.pose,640,360),null);
 const edge=cameraGuideEdge([-5,0,0],[100,10,0],spec.pose,640,360);assert(edge&&edge.flat().every(Number.isFinite));
 assert(edge.every(p=>p[0]>=0&&p[0]<=640&&p[1]>=0&&p[1]<=360));
 for(const k of [-90,0,90])for(const x of [.2,.5,.75])for(const y of [.15,.5,.8]){
  const u=warpPhotoUv(x,y,k),d=displayGuidePoint([640*u[0],360*u[1]],640,360,k);
  assert(Math.abs(d[0]-640*x)<.02&&Math.abs(d[1]-360*y)<.02);
 }
});
