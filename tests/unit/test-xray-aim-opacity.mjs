import assert from "node:assert/strict";
import {drawXray,xrayAimFocusEnabled} from "../../src/browser/render/replay-overlays.js";
for(const [w,h,dpr] of [[1280,720,1],[390,260,3],[844,390,3]]){
  const words=[],strokes=[],ctx={globalAlpha:.9,save(){this.saved=this.globalAlpha},restore(){this.globalAlpha=this.saved},measureText(s){return {width:s.length*8*dpr}},strokeText(...args){strokes.push({label:args[0],alpha:this.globalAlpha})},fillText(...args){words.push({label:args[0],alpha:this.globalAlpha})}};
  const canvas={width:w*dpr,height:h*dpr,clientWidth:w,clientHeight:h,dataset:{},getContext:()=>ctx};
  const cx=w/2,cy=h/2,area={left:(cx-12)*dpr,right:(cx+12)*dpr,top:(cy-12)*dpr,bottom:(cy+12)*dpr};
  const distances=[0,8,16,24,32,80];
  const actors=distances.map((d,i)=>({slot:i+1,min:[(cx+d-(d===0?10:0))/w,(cy-20)/h],max:[(cx+d+10)/w,(cy+20)/h],occluded:i%2===0}));
  const players=actors.map(a=>({slot:a.slot,name:"Player "+a.slot,team:a.slot%2?"CT":"TERRORIST"}));
  const camera={actors,xrayModels:actors.map(a=>a.slot)};
  drawXray(canvas,camera,players,true,area);
  assert.equal(words.length,6);assert.deepEqual(words,strokes);assert.equal(canvas.dataset.xrayActors,"6");
  const values=words.map(x=>x.alpha/.9);
  assert(Math.abs(values[0]-.38)<1e-12);for(let i=1;i<5;i++)assert(values[i]>values[i-1]);
  assert(Math.abs(values[2]-.69)<1e-12);assert.equal(values[4],1);assert.equal(values[5],1);assert.equal(ctx.globalAlpha,.9);
  words.length=0;strokes.length=0;drawXray(canvas,camera,players,true,null,true);
  assert.deepEqual(words.map(x=>x.alpha/.9),values,"unscoped living first-person has focus without a reticle rectangle");
  words.length=0;strokes.length=0;drawXray(canvas,camera,players,true,null,false);
  assert(words.every(x=>x.alpha===.9),"chase/clean/no reticle keeps full ambient opacity");
  assert.equal(words.length,6);assert.equal(ctx.globalAlpha,.9);
  console.log("PASS smooth actor-relative label opacity",w,h,dpr,values.map(x=>x.toFixed(3)));
}

const player={slot:7,solid:3,health:100,weapon:"models/p_awp.mdl",fov:90};
assert(xrayAimFocusEnabled(player),"unscoped AWP still has first-person aiming focus");
assert(!xrayAimFocusEnabled(player,true),"chase has no aiming focus");
assert(!xrayAimFocusEnabled(player,false,true),"clean has no aiming focus");
assert(!xrayAimFocusEnabled({...player,slot:0}),"nonplayer camera has no aiming focus");
assert(!xrayAimFocusEnabled({...player,solid:0}),"dead/non-solid camera has no aiming focus");
assert(!xrayAimFocusEnabled({...player,solid:undefined,health:0}),"dead fallback has no aiming focus");
console.log("PASS living unscoped first-person focus independent of reticle; chase/clean/free/dead off");
