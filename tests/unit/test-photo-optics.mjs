import test from 'node:test';
import assert from 'node:assert/strict';
import {apertureSamples,insideAperture,photoLensPlan,focusPlaneDistance,cameraBasis,PHOTO_DEFAULTS,BOKEH_SHAPES} from '../../src/browser/photo/replay-photo-optics.js';
import {seedPhotoCamera} from '../../src/browser/photo/replay-photo-mode.js';
test('all six apertures are deterministic, bounded and distinct',()=>{
 const shapes=BOKEH_SHAPES.map(s=>apertureSamples(s,48));
 assert.equal(new Set(shapes.map(JSON.stringify)).size,6);
 for(let i=0;i<shapes.length;i++){assert.equal(shapes[i].length,48);assert.deepEqual(shapes[i],apertureSamples(BOKEH_SHAPES[i],48));for(const p of shapes[i])assert(insideAperture(BOKEH_SHAPES[i],...p));}
 assert(insideAperture('Heart',-.5,-.4));assert(insideAperture('Heart',.5,-.4));assert(!insideAperture('Heart',0,-.8));assert(!insideAperture('Star',.8,.7));
});
test('parallel lens samples align the focus plane for wide, portrait and rolled cameras',()=>{
 for(const [w,h] of [[1920,1080],[390,844],[800,600]])for(const pose of [{origin:[30,20,10],angles:[0,0,0],fov:90},{origin:[100,200,30],angles:[-20,132,34],fov:50}]){
  const focus=200,plan=photoLensPlan(pose,{...PHOTO_DEFAULTS,dof:true,focus,aperture:100,shape:'Star'},w,h,48);
  const {forward,right,up}=cameraBasis(pose.angles),target=pose.origin.map((o,i)=>o+focus*forward[i]+15*right[i]+7*up[i]);
  const project=(p,fov)=>{const a=w/h,tan=Math.tan(fov*Math.PI/360)*(a>1.5?a*.75:1),f=w/(2*tan);const d=target.map((v,i)=>v-p.origin[i]),dot=b=>d.reduce((s,v,i)=>s+v*b[i],0),z=dot(forward);return [w/2+f*dot(right)/z,h/2-f*dot(up)/z];};
  const expect=project(pose,pose.fov);
  for(const sample of plan.samples){const p=project(sample.pose,sample.pose.fov).map((v,i)=>v*plan.overscan+(1-plan.overscan)*[w,h][i]/2+sample.shift[i]);assert(Math.hypot(p[0]-expect[0],p[1]-expect[1])<1e-8);}
  assert(Math.abs(focusPlaneDistance(pose,target)-focus)<1e-8);
  assert(plan.overscan>1);
 }
});
test('disabled DOF keeps exact pose; photo seed keeps displayed projection and original immutable',()=>{
 const original={origin:[1,2,3],angles:[12,40,8],fov:90,projectionFov:30};
 const p=seedPhotoCamera(original);assert.equal(p.fov,30);assert.equal(p.angles[2],8);
 p.origin[0]=10;assert.equal(original.origin[0],1);
 const result=photoLensPlan(p,PHOTO_DEFAULTS,400,300,48);assert.equal(result.overscan,1);assert.deepEqual(result.samples,[{pose:p,shift:[0,0]}]);
});

test('all Studio color looks blend to exactly neutral without changing optics',async()=>{
 const {PHOTO_LOOKS,PHOTO_GRADE_KEYS,blendPhotoLook,normalizePhotoSettings}=await import('../../src/browser/photo/replay-photo-optics.js');
 assert.equal(Object.keys(PHOTO_LOOKS).length,11);
 for(const name of Object.keys(PHOTO_LOOKS)){
  assert.deepEqual(blendPhotoLook(name,0),PHOTO_LOOKS.Neutral);
  assert.deepEqual(blendPhotoLook(name,100),PHOTO_LOOKS[name]);
  const optics={...PHOTO_DEFAULTS,dof:true,shape:'Star',focus:81,...blendPhotoLook(name,37)};
  const state=normalizePhotoSettings({optics,look:name,intensity:37,fov:65,resolution:2,grid:true,tab:'grade'});
  assert.equal(state.look,name);assert.deepEqual(state.optics,optics);assert.equal(state.fov,65);assert.equal(state.resolution,2);assert.equal(state.grid,true);assert.equal(state.tab,'grade');
  assert.equal(normalizePhotoSettings({optics:{...optics,exposure:2},look:name,intensity:37}).look,'Custom');
 }
 assert.deepEqual(blendPhotoLook('Golden',50),{exposure:.06,contrast:104,saturation:106,warmth:12.5,tint:0,vignette:9,grain:0});
 assert.equal(normalizePhotoSettings({optics:{shape:'Fake',focus:-1,warmth:Infinity,tint:101,dof:'true'},look:'toString',intensity:101,fov:360}).look,'Custom');
 const defaults=normalizePhotoSettings(null);assert.equal(defaults.look,'Neutral');assert.deepEqual(defaults.optics,PHOTO_DEFAULTS);
});
