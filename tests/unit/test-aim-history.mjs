import assert from 'node:assert/strict';import {aimHistoryLength,aimHistoryPoints,projectAimDirection,recordedModelAngles} from '../../src/browser/review/replay-aim-history.js';
assert.equal(aimHistoryLength(0),500);assert.equal(aimHistoryLength(3),100);assert.equal(aimHistoryLength(5000),1500);assert.deepEqual(recordedModelAngles([350,20,0]),[30,20,0]);
const camera={firstPersonPlayer:1,recorded:true,angles:[0,0,0],fov:90};assert.deepEqual(projectAimDirection([0,0,0],camera,1920,1080),[960,540]);assert.ok(projectAimDirection([0,10,0],camera,1920,1080)[0]<960);assert.ok(projectAimDirection([10,0,0],camera,1920,1080)[1]>540);assert.equal(projectAimDirection([0,180,0],camera,1920,1080),null);assert.ok(Math.abs(projectAimDirection([0,-179,0],{...camera,angles:[0,179,0]},1920,1080)[0]-960)<30);
const row=(time,angles=[1,10,0],origin=[0,0,0],patch={})=>({time,pov:{slot:1,own:true,angles,punch:[1,0,0],origin,signature:[1,0,null,false,false],...patch},model:{slot:1,uid:10,angles:[0,0,0],origin,hull:0}});
const frame={time:2,roundResetTime:0,pov:{cameraPlayer:1,cameraPlayerSource:'recordedViewEntity',slot:1,health:100,spectator:false,intermission:false,viewEntity:1,observerMode:0,origin:[0,0,0],angles:[0,0,0],refdefPunch:[0,0,0]},roster:[{slot:1,userId:10}],aimHistory:{slot:1,rows:[row(1.7),row(1.8),row(1.9)]}};
let h=aimHistoryPoints(frame,camera,1,500);assert.equal(h.source,'recordedRefdef');assert.equal(h.points.length,4);assert.deepEqual(h.frameMarks.map(r=>r.time),[1.9,1.8,1.7]);assert.equal(aimHistoryPoints({...frame,aimHistory:{slot:1,rows:[...frame.aimHistory.rows,row(2)]}},camera,1,500).frameMarks.length,4);assert.deepEqual(h.points[1].angles,[1,10,0]);assert.deepEqual(aimHistoryPoints(frame,camera,1,500,true).points[1].angles,[0,10,0]);
assert.equal(aimHistoryPoints({...frame,aimHistory:{slot:2,rows:[]}},camera,1,500),null);
assert.equal(aimHistoryPoints({...frame,aimHistory:{slot:1,rows:[row(1.7),row(1.8),row(1.9,[0,0,0],[129,0,0])]}},camera,1,500).points.length,1);
assert.equal(aimHistoryPoints({...frame,aimHistory:{slot:1,rows:[row(1.7),row(1.8)]}},camera,1,500).points.length,1);
assert.equal(aimHistoryPoints({...frame,roundResetTime:1.85},camera,1,500).points.length,2);
assert.equal(aimHistoryPoints({...frame,aimHistory:{slot:1,rows:[row(1.7),row(1.8),row(1.9,[0,0,0],[0,0,0],{signature:[2,0,null,false,false]})]}},camera,1,500).points.length,1);
const modelFrame={time:2,players:[{slot:1,solid:2,origin:[0,0,0],angles:[350,20,0]}],roster:frame.roster,aimHistory:{slot:1,rows:[{time:1.95,model:{slot:1,uid:10,origin:[0,0,0],angles:[350,10,0]}},{time:1.98,model:{slot:1,uid:10,origin:[0,0,0],angles:[350,12,0]}}]}};
h=aimHistoryPoints(modelFrame,{...camera,recorded:false},1,500);assert.equal(h.source,'recordedModelPose');assert.deepEqual(h.points[0].angles,camera.angles);assert.deepEqual(h.points[1].angles,[30,12,0]);assert.equal(aimHistoryPoints({...modelFrame,roster:[{slot:1,userId:11}]},{...camera,recorded:false},1,500).points.length,1);
console.log('PASS renderer projection, raw model pitch, exact endpoint, recorded own recoil subtraction, UID/camera cut/teleport/gap/round resets');

const inputFrame={...frame,pov:{...frame.pov,clientAngles:[0,0,0]},aimHistory:{slot:1,rows:[row(1.7,[5,10,0],[0,0,0],{clientAngles:[0,8,0]}),row(1.8,[6,10,0],[0,0,0],{clientAngles:[0,9,0]}),row(1.9,[7,10,0],[0,0,0],{clientAngles:[0,10,0]})]}};const inputHistory=aimHistoryPoints(inputFrame,{...camera,punchSource:'recordedClientAngles'},1,500,true);assert.equal(inputHistory.source,'recordedClientAngles');assert.deepEqual(inputHistory.points[1].angles,[0,10,0]);assert.deepEqual(inputHistory.frameMarks[2].angles,[0,8,0]);assert.equal(aimHistoryPoints({...inputFrame,aimHistory:{slot:1,rows:[row(1.9)]}},{...camera,punchSource:'recordedClientAngles'},1,500,true).points.length,1);console.log('PASS recorded pre-shake history source and missing-data boundary');

const {directionAngle,aimSpeedColor,recordedAimSpeeds,drawAimHistory,clearAimHistoryData}=await import('../../src/browser/review/replay-aim-history.js');
assert.ok(Math.abs(directionAngle([0,179,0],[0,-179,0])-2)<1e-8);
assert.ok(Math.abs(directionAngle([0,0,0],[10,0,120])-10)<1e-8);
assert.equal(directionAngle([0,0,0],[0,NaN,0]),null);
assert.deepEqual(aimSpeedColor(null),[246,248,255]);assert.deepEqual(aimSpeedColor(0),[246,248,255]);
assert.deepEqual(aimSpeedColor(90),[224,255,166]);assert.deepEqual(aimSpeedColor(240),[136,255,80]);assert.deepEqual(aimSpeedColor(430),[67,255,125]);assert.deepEqual(aimSpeedColor(580),[255,104,210]);assert.deepEqual(aimSpeedColor(900),[255,18,40]);assert.deepEqual(aimSpeedColor(2880),[255,18,40]);
assert.deepEqual(aimSpeedColor(165),[180,255,123]);assert.deepEqual(aimSpeedColor(740),[255,61,125]);
const marks=[{time:1.04,angles:[0,1.8,0]},{time:1.02,angles:[0,-179,0]},{time:1.01,angles:[0,179,0]}];
const rates=recordedAimSpeeds(marks,1.04);assert.equal(rates.size,2);assert.ok(Math.abs(rates.get(1.02)-200)<1e-8);assert.ok(rates.get(1.04)>8000);
const badGap=recordedAimSpeeds([{time:1.2,angles:[0,30,0]},{time:1.0,angles:[0,0,0]}]);assert.equal(badGap.size,0);
const badSample=recordedAimSpeeds([{time:1.12,angles:[0,30,0]},{time:1.1,angles:[NaN,0,0]},{time:1.09,angles:[0,0,0]}]);assert.equal(badSample.size,0);
const duplicate=recordedAimSpeeds([{time:1.01,angles:[0,2,0]},{time:1,angles:[0,50,0]},{time:1,angles:[0,0,0]}]);assert.equal(duplicate.size,1);assert.ok(Math.abs(duplicate.get(1.01)-4800)<1e-8);

const renderFrame={...frame,time:2,aimHistory:{slot:1,rows:[row(1.82,[0,0,0]),row(1.86,[0,1,0]),row(1.9,[0,8,0]),row(1.94,[0,30,0]),row(1.948,[0,40,0])]}};
const strokes=[];const colorCtx={save(){},restore(){},clip(){},beginPath(){},moveTo(){},lineTo(){},arc(){},stroke(){strokes.push({width:this.lineWidth,color:this.strokeStyle});},fill(){}};
const mockCanvas={dataset:{},width:1200,height:800,clientWidth:1200,getContext:()=>colorCtx};
drawAimHistory(mockCanvas,renderFrame,{...camera,angles:[0,12,0]},1,500);
const rendered=JSON.parse(mockCanvas.dataset.aimHistorySpeeds);
assert.ok(rendered.some(x=>x.rate===25));assert.ok(rendered.some(x=>x.rate===175));assert.ok(rendered.some(x=>x.rate===550));assert.ok(rendered.some(x=>x.rate===1250));assert.equal(rendered.at(-1).rate,null,'presented endpoint is not a recorded velocity interval');
for(const point of rendered.filter(p=>p.rate!==null))assert.deepEqual(point.rgb,aimSpeedColor(point.rate));
assert.equal(strokes.length,rendered.length*2);
assert(strokes.every(p=>p.width<=1.5));
for(let i=0;i<strokes.length;i+=2){assert(strokes[i].color.startsWith("rgba(8,12,16,"));assert(strokes[i].width>strokes[i+1].width);}

clearAimHistoryData(mockCanvas);assert.equal(mockCanvas.dataset.aimHistorySpeeds,undefined);
console.log('PASS continuous fixed speed palette, shortest angles, true sample-time deltas, no invalid-gap or presented-endpoint inference');
