import assert from 'node:assert/strict';
import {drawReviewGeometry,validReviewEdge,visibleReviewGeometry,trailPoseHistory} from '../../src/browser/review/replay-review-geometry.js';
const e=[[0.2,0.3],[0.8,0.9]];assert(validReviewEdge(e));assert(!validReviewEdge([[NaN,0],[1,1]]));assert(!validReviewEdge([[0,-2],[1,1]]));
const actor={source:'loadedMdlClientPose',boxes:[{group:1,edges:[e]}]};
const camera={reviewHistory:{slot:3,source:'recordedEntityOrigin',path:[{edge:e,age:.5}],ghosts:[{...actor,age:.4}]},reviewHitboxes:[actor]};
assert.equal(visibleReviewGeometry(camera,{history:true,slot:4}).history,null);assert.equal(visibleReviewGeometry(camera,{history:true,slot:3}).history.slot,3);assert.equal(visibleReviewGeometry(camera,{}).hitboxes.length,0);
const c={count:0,save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){this.count++;},setLineDash(){}};
const canvas={width:1920,height:1080,clientWidth:960,dataset:{},getContext:()=>c};
drawReviewGeometry(canvas,camera,{history:true,hitboxes:true,slot:3});assert.equal(c.count,3);assert.equal(canvas.dataset.reviewPathSegments,'1');assert.equal(canvas.dataset.reviewGhostPoses,'1');assert.equal(canvas.dataset.reviewHitboxActors,'1');
drawReviewGeometry(canvas,camera,{});assert.equal(c.count,3);assert.equal(Object.keys(canvas.dataset).length,0);
console.log('PASS geometry overlay validation, selected-slot guard, clear and draw');

const input={slot:3,source:'recordedEntityOrigin',rows:[{time:1,origin:[1,2,3],pose:{sequence:42}}]};
const only=trailPoseHistory(input);assert.deepEqual(only.rows,[{time:1,origin:[1,2,3]}]);assert(input.rows[0].pose);
camera.reviewHistory.path.push({edge:e,age:2.9});
drawReviewGeometry(canvas,camera,{trail:true,slot:3,team:'CT'});assert.equal(c.count,5);assert.equal(canvas.dataset.playerTrailSegments,'2');assert.equal(canvas.dataset.playerTrailSource,'recordedEntityOrigin');assert.equal(canvas.dataset.reviewGhostPoses,undefined);
drawReviewGeometry(canvas,camera,{trail:true,history:true,slot:3,team:'CT'});assert.equal(c.count,8);assert.equal(canvas.dataset.playerTrailSegments,'2');assert.equal(canvas.dataset.reviewGhostPoses,'1');
drawReviewGeometry(canvas,camera,{trail:true,slot:4});assert.equal(c.count,8);assert.equal(canvas.dataset.playerTrailSegments,undefined);
console.log('PASS independent trajectory trail, ghost suppression, source and slot gating');
