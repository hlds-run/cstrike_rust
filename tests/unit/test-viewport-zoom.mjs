import assert from 'node:assert/strict';
import {VIEWPORT_ZOOM_MAX,viewportZoomFactor,viewportWheelTarget} from '../../src/browser/camera/replay-viewport-zoom.js';
import {projectAimDirection} from '../../src/browser/review/replay-aim-history.js';
assert.equal(viewportZoomFactor(NaN),1);assert.equal(viewportZoomFactor(-4),1);assert.equal(viewportZoomFactor(999),VIEWPORT_ZOOM_MAX);
assert.equal(viewportWheelTarget(1,100),1);assert(viewportWheelTarget(1,-100)>1);assert(viewportWheelTarget(2,100)<2);
assert.equal(viewportWheelTarget(6,-2000),6);assert.equal(viewportWheelTarget(1,0),1);
assert.equal(viewportWheelTarget(1,-3,1),viewportWheelTarget(1,-48,0));
assert(viewportWheelTarget(1,-5,0,500,true)>viewportWheelTarget(1,-5,0,500,false));
const camera={angles:[-13,30,0],fov:90};
for(const factor of [2,4,6]){
 const projectionFov=2*Math.atan(Math.tan(camera.fov*Math.PI/360)/factor)*180/Math.PI;
 for(const [w,h] of [[1920,1080],[1024,768],[390,844]]){
  const before=projectAimDirection([-12,31,0],camera,w,h),after=projectAimDirection([-12,31,0],{...camera,projectionFov},w,h),center=projectAimDirection(camera.angles,{...camera,projectionFov},w,h);
  assert(Math.abs(center[0]-w/2)<1e-8&&Math.abs(center[1]-h/2)<1e-8);
  assert(Math.abs((after[0]-w/2)-factor*(before[0]-w/2))<1e-8);
  assert(Math.abs((after[1]-h/2)-factor*(before[1]-h/2))<1e-8);
 }
}
console.log('PASS observer wheel ranges, trackpad, pixel/line deltas, bounded magnification and aim-history projection centered at unchanged reticle');
