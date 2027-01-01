import assert from 'node:assert/strict';
import {drawClassicAim} from '../../src/browser/hud/replay-hud.js';
function draw(player, events=[], fixed=false, clean=false, visual=null, respect=false){
  const rects=[];const ctx={clearRect(){},fillRect(...a){rects.push([this.fillStyle,...a]);},beginPath(){},rect(){},arc(){},fill(){},save(){},clip(){},restore(){},moveTo(){},lineTo(){},stroke(){}};
  const canvas={width:1280,height:720,clientWidth:1280,clientHeight:720,dataset:{},getContext:()=>ctx};
  drawClassicAim(canvas,player,{width:1280,height:720},2,events,clean,'vector',visual,respect,null,canvas,fixed);
  return {rects,dataset:canvas.dataset};
}
const player={slot:1,solid:3,health:100,fov:90,weapon:'models/p_ak47.mdl',velocity:[0,0,0]};
const firing=[{weapon:'ak47',sound:true,time:1.9},{weapon:'ak47',sound:true,time:1.98}];
const moving={...player,velocity:[250,0,0]};
const normal=draw(player),fixed=draw(player,[],true);
assert.equal(normal.dataset.crosshairSpread,'dynamic');assert.equal(fixed.dataset.crosshairSpread,'fixed');assert.deepEqual(normal.rects,fixed.rects);
assert.notDeepEqual(draw(moving,firing).rects,normal.rects);assert.deepEqual(draw(moving,firing,true).rects,fixed.rects);
assert.deepEqual(draw({...player,weapon:'models/p_deagle.mdl',hull:1},[],true).rects,draw({...player,weapon:'models/p_deagle.mdl',hull:0},[],true).rects);
assert.deepEqual(draw({...player,weapon:'models/p_awp.mdl',fov:20},firing,true),draw({...player,weapon:'models/p_awp.mdl',fov:20},firing,false));
assert.equal(draw(player,firing,true,true).dataset.aim,'none');assert.equal(draw(player,firing,true,false,{flags:64},true).dataset.aim,'none');
assert.deepEqual(draw(moving,firing,false),draw(moving,firing,false));
console.log('PASS No Spread fixes reticle only, preserves scopes and HUD flags, default dynamic geometry unchanged');
