import assert from 'node:assert/strict';import fs from 'node:fs';
import {plantViewPose} from '../../src/browser/hud/replay-hud.js';import {withPlantKeypadSounds} from '../../src/browser/audio/replay-audio.js';
const plant={kind:'plant',slot:4,start:10,end:13,confirmed:true,source:'recorded C4 animation (estimated start)'},index={actions:[plant],phases:[{time:13,origin:[0,0,0]}]};
const actor={slot:4,weapon:'models/p_c4.mdl',solid:2,health:100,weaponDeployTime:8},other={slot:5,weapon:'models/p_c4.mdl',solid:2};
const snapshot={time:11.5,players:[actor,other]},state={};const p=plantViewPose(index,state,snapshot,actor);
assert.equal(p.players[0].viewEvent.sequence,3);assert.equal(p.players[0].viewEvent.time,10);assert.equal(p.players[1],other);assert.equal(actor.viewEvent,undefined);assert.equal(p.animation.source,'reconstructedPlantAnimation');
for(const x of [9.9,13,14])assert.equal(plantViewPose(index,state,{...snapshot,time:x},actor).animation,null);
assert.equal(plantViewPose(index,state,snapshot,other).animation,null);assert.equal(plantViewPose(index,state,snapshot,actor,true).animation,null);assert.equal(plantViewPose(index,state,snapshot,{...actor,health:0}).animation,null);
const native={...actor,viewEvent:{weapon:'c4',sequence:3,time:10.1}};assert.equal(plantViewPose(index,state,{...snapshot,players:[native]},native).animation,null);
const chosen={...actor,pov:true};const local={slot:4,viewModel:'models/v_c4.mdl',weaponAnimation:0,weaponAnimationTime:8};
assert.equal(plantViewPose(index,state,{...snapshot,pov:local},chosen).pov.weaponAnimation,3);
const exact={...local,weaponAnimation:3,weaponAnimationTime:10.04};assert.equal(plantViewPose(index,state,{...snapshot,pov:exact},chosen).pov,exact);
const timerState={teams:{4:'TERRORIST'},progress:{4:{time:10,start:10,end:13,total:3}}};assert.equal(plantViewPose({actions:[]},timerState,{...snapshot,pov:local},chosen).animation.source,'recordedPlantProgressAnimation');
assert.equal(plantViewPose({actions:[]},{...timerState,progress:{}},{...snapshot,pov:local},chosen).animation,null);
const cues=withPlantKeypadSounds([],index);assert.equal(cues.length,7);assert(cues.every(e=>Math.abs((e.time-p.animation.time)*33-Math.round((e.time-p.animation.time)*33))<1e-8));
if(process.env.C4_MDL){const b=fs.readFileSync(process.env.C4_MDL),offset=b.readInt32LE(168)+3*176;assert.equal(b.toString('ascii',offset,offset+11),'pressbutton');assert.equal(b.readFloatLE(offset+32),33);assert.equal(b.readInt32LE(offset+56),101);}
console.log('PASS native C4 sequence, shared audio timestamps, seek, camera isolation, recorded priority and POV timer');
