import test from "node:test";
import assert from "node:assert/strict";
import {CAMERA_TRACKS,DEFAULT_CAMERA_EASING,autoCameraKeys,cameraKeyRefs,cameraKeyRange,applyCameraEasing,putCameraKey,moveCameraKeys,sampleCameraPath,sampleCameraTrack,cameraPathTimes,easeCamera} from "../../src/browser/photo/replay-photo-keyframes.js";
import {PHOTO_DEFAULTS,normalizePhotoSettings,warpPhotoUv} from "../../src/browser/photo/replay-photo-optics.js";
const spec={pose:{origin:[0,0,0],angles:[0,170,0],fov:90},optics:{...PHOTO_DEFAULTS}};
test("ease modes are monotonic, exact at endpoints and different inside",()=>{
 const keys=["linear","ease-in","ease-out","ease-in-out"];
 for(const k of keys){assert.equal(easeCamera(0,k),0);assert.equal(easeCamera(1,k),1);let a=0;for(let i=1;i<=100;i++){const b=easeCamera(i/100,k);assert(b>=a);a=b;}}
 assert(easeCamera(.25,"ease-in")<.25);assert(easeCamera(.25,"ease-out")>.25);assert.equal(easeCamera(.5,"ease-in-out"),.5);
});
test("independent parameter keys, shortest angle, held discrete lens, exact endpoints",()=>{
 const t={};putCameraKey(t,"p0",1,100,"linear");putCameraKey(t,"p0",3,300);putCameraKey(t,"a1",1,170);putCameraKey(t,"a1",3,-170);putCameraKey(t,"fov",2,60);putCameraKey(t,"fov",4,120,"ease-out");putCameraKey(t,"fisheye",1,-100);putCameraKey(t,"fisheye",3,100);putCameraKey(t,"shape",1,"Heart");putCameraKey(t,"shape",3,"Star");putCameraKey(t,"dof",1,false);putCameraKey(t,"dof",3,true);
 const v=sampleCameraPath(spec,t,2);
 assert.deepEqual(v.pose.origin,[200,0,0]);assert.equal(v.pose.angles[1],-180);assert.equal(v.pose.fov,60);assert.equal(v.optics.fisheye,0);assert.equal(v.optics.shape,"Heart");assert.equal(v.optics.dof,false);
 assert.equal(sampleCameraPath(spec,t,3).optics.shape,"Star");assert.equal(sampleCameraPath(spec,t,9).pose.fov,120);assert.equal(sampleCameraPath(spec,t,0).pose.origin[0],100);
 assert.deepEqual(sampleCameraPath(spec,t,2,{lensOnly:true}).pose,spec.pose);assert.equal(spec.optics.fisheye,0);assert.equal(CAMERA_TRACKS.length,21);
});
test("retiming aggregate keys preserves independent timing and rejects collisions",()=>{
 const t={};for(const id of ["p0","fov"])putCameraKey(t,id,1,100);putCameraKey(t,"fov",3,80);putCameraKey(t,"p1",2,5);
 assert.equal(moveCameraKeys(t,["p0","fov"],1,3),false);assert.equal(moveCameraKeys(t,["p0","fov"],1,1.5),true);
 assert.deepEqual(cameraPathTimes(t),[1.5,2,3]);assert.equal(t.p1[0].time,2);assert.equal(t.fov[0].time,1.5);
});
test("signed distortion is centered, isotropic, bounded and monotonic without diagonal seams",()=>{
 for(const strength of [-100,-50,0,50,100])for(let x=0;x<=20;x++)for(let y=0;y<=20;y++){
  const p=[x/20,y/20],w=warpPhotoUv(...p,strength);
  assert(w.every(v=>v>=-1e-8&&v<=1+1e-8));const radius=Math.hypot(p[0]-.5,p[1]-.5);if(radius>0){assert(Math.abs((p[0]-.5)*(w[1]-.5)-(p[1]-.5)*(w[0]-.5))<1e-8);}
 }
 for(const v of [-100,100]){let prev=0;for(let i=0;i<100;i++){const radius=i/200;const a=warpPhotoUv(.5+radius,.5,v)[0]-.5;const b=warpPhotoUv(.5+radius/Math.SQRT2,.5+radius/Math.SQRT2,v);assert(Math.abs(a-Math.hypot(b[0]-.5,b[1]-.5))<1e-8);assert(a>=prev);prev=a;}}
 assert(warpPhotoUv(.75,.5,-100)[0]>.75);assert(warpPhotoUv(.75,.5,100)[0]<.75);
 assert.deepEqual(warpPhotoUv(.5,.5,-100),[.5,.5]);assert.deepEqual(warpPhotoUv(.2,.8,0),[.2,.8]);assert.equal(normalizePhotoSettings({optics:{fisheye:-60}}).optics.fisheye,-60);
});

test("auto key records changed channels only and preserves existing key easing",()=>{
 const tracks={},next=structuredClone(spec);next.pose.origin[0]=50;next.optics.fisheye=-60;
 assert.deepEqual(autoCameraKeys(tracks,spec,next,1).map(e=>e.id),["p0","fisheye"]);
 assert.deepEqual(autoCameraKeys(tracks,next,next,1),[]);
 tracks.p0[0].easing="ease-in-out";const later=structuredClone(next);later.pose.origin[0]=80;later.pose.angles[1]=-160;
 autoCameraKeys(tracks,next,later,1.0001);
 assert.equal(tracks.p0.length,1);assert.equal(tracks.p0[0].easing,"ease-in-out");assert.equal(tracks.p0[0].value,80);
 assert.equal(tracks.a1[0].value,-160);assert.equal(tracks.fisheye.length,1);
 const end=structuredClone(later);end.pose.origin[0]=100;autoCameraKeys(tracks,later,end,3);
 assert.equal(sampleCameraPath(spec,tracks,2).pose.origin[0],90);
 for(let i=0;i<126;i++)putCameraKey(tracks,"p0",10+i,i);
 const reject=structuredClone(end);reject.pose.origin[0]=110;reject.optics.fisheye=30;
 assert.equal(autoCameraKeys(tracks,end,reject,200),null);assert.equal(tracks.fisheye.length,1);
});

test("new keys default to smooth and discrete keys snap to millisecond playhead",()=>{
 const tracks={};putCameraKey(tracks,"fov",1,60);putCameraKey(tracks,"fov",3,120);
 assert.equal(tracks.fov[0].easing,DEFAULT_CAMERA_EASING);assert.equal(DEFAULT_CAMERA_EASING,"smooth");
 assert.equal(sampleCameraTrack(tracks.fov,1.5,"number"),69.375);
 putCameraKey(tracks,"dof",1,true);putCameraKey(tracks,"dof",2.001,false);
 assert.equal(sampleCameraTrack(tracks.dof,2.0007,"discrete"),false);
 assert.equal(sampleCameraTrack(tracks.dof,2,"discrete"),true);
 assert.equal(sampleCameraTrack(tracks.dof,1.9,"discrete"),true);
 const a=sampleCameraPath(spec,tracks,2.0007),b=structuredClone(a);b.optics.dof=true;
 autoCameraKeys(tracks,a,b,2.0007);
 assert.equal(tracks.dof.length,2);assert.equal(tracks.dof.at(-1).value,true);assert.equal(tracks.dof.at(-1).easing,"hold");
});

test("smooth spline passes through intermediate keys with matched nonzero speed and no overshoot",()=>{
 const tracks={};for(const [t,v] of [[0,0],[1,100],[2.5,160],[4,400]])putCameraKey(tracks,"p0",t,v);
 const value=t=>sampleCameraTrack(tracks.p0,t,"number"),h=1e-5;
 assert.equal(value(1),100);assert.equal(value(2.5),160);
 for(const t of [1,2.5]){const before=(value(t)-value(t-h))/h,after=(value(t+h)-value(t))/h;assert(before>1&&after>1);assert(Math.abs(before-after)<.01);}
 assert(Math.abs((value(h)-value(0))/h)<.01);assert(Math.abs((value(4)-value(4-h))/h)<.01);
 let last=0;for(let i=1;i<=400;i++){const v=value(i/100);assert(v>=last&&v<=400);last=v;}
 const yaw={};for(const [t,v] of [[0,170],[1,-170],[2,-150]])putCameraKey(yaw,"a1",t,v);
 assert.equal(sampleCameraTrack(yaw.a1,1,"angle"),-170);assert(Math.abs(sampleCameraTrack(yaw.a1,.5,"angle"))>170);
});
test("batch selection applies outgoing easing only to selected continuous channels",()=>{
 const t={};for(const id of ["p0","p1","fov","dof"])for(const time of [1,2,3])putCameraKey(t,id,time,id==="dof"?true:time*30);
 const refs=cameraKeyRange(t,{id:"p0",time:1},{id:"p1",time:2});assert.equal(refs.length,4);
 assert.equal(applyCameraEasing(t,refs,"ease-out"),4);
 assert.deepEqual(t.p0.map(k=>k.easing),["ease-out","ease-out","smooth"]);
 assert.deepEqual(t.p1.map(k=>k.easing),["ease-out","ease-out","smooth"]);
 assert.deepEqual(t.fov.map(k=>k.easing),["smooth","smooth","smooth"]);
 assert.equal(applyCameraEasing(t,cameraKeyRefs(t,"all",3),"linear"),3);
 assert.equal(t.dof[2].easing,"hold");assert.equal(t.fov[2].easing,"linear");
});
