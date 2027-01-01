import assert from 'node:assert/strict';import {drawXray} from '../../src/browser/render/replay-overlays.js';
const drawn=[],strokes=[],ctx={save(){},restore(){},measureText(s){return {width:s.length*8}},strokeText(...args){strokes.push(args)},fillText(...args){drawn.push(args)}};
const canvas={width:1280,height:720,dataset:{},getContext:()=>ctx};
const actors=[{slot:1,min:[.1,.2],max:[.2,.3],occluded:false},{slot:2,min:[.4,.5],max:[.5,.7],occluded:true},{slot:3,min:[.6,.7],max:[.7,.8],occluded:false},{slot:4,min:[0,0],max:[.03,.4],occluded:false}];
const players=[{slot:1,name:'Visible',team:'CT',hotkey:'1'},{slot:2,name:'Hidden',team:'TERRORIST',hotkey:'0'},{slot:3,name:'Unsubmitted'},{slot:4,name:'Very long name on edge'}];
drawXray(canvas,{actors,xrayModels:[1,2,4]},players,true);assert.deepEqual(drawn.map(d=>d[0]),['1 · Visible','0 · Hidden','Very long name on edge']);assert.deepEqual(strokes,drawn);assert.equal(canvas.dataset.xrayActors,'3');assert(drawn[2][1]>30&&drawn[2][2]>=12);
drawn.length=0;drawXray(canvas,{actors,xrayModels:[1,2,4]},players,false);assert.equal(drawn.length,0);
console.log('PASS visible and hidden actor labels, no unsubmitted or disabled label, edge clipping');
