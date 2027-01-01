import assert from "node:assert/strict";
import {isRadioEffect,isEffectPath,stereoGain,prepareEffects} from "../../src/browser/audio/replay-audio.js";
let e={kind:"sound",source:"recordedRadio",time:10,entity:0,sender:0,channel:0,origin:[0,0,0],volume:1,pitch:100,attenuation:0,flags:0,static:false,path:"sound/radio/ctwin.wav"};
assert(isRadioEffect(e.path));assert(isEffectPath(e.path));
assert(isEffectPath("sound/radio/ct_fireinhole.wav"));
for(const path of ["radio/ctwin.wav","sound/radio/unknown.wav","sound/radio/music.wav","sound/radio/../ctwin.wav","https://example.com/ctwin.wav","sound/music/theme.wav"]){assert(!isEffectPath(path));}
for(const listener of [null,{slot:1,origin:[10000,100,100],angles:[0,90,0]}])assert.deepEqual(stereoGain(e,listener),[1,1]);
const events=prepareEffects([e,{kind:"stop",time:10.05,entity:0,channel:0},{...e,entity:1,sender:1,path:"sound/radio/bombdef.wav"},{...e,time:10.1,path:"sound/radio/terwin.wav"},{...e,kind:"sound",source:"recordedLocal",entity:1,channel:3,path:"sound/items/gunpickup2.wav"}]).events;
assert.equal(events.length,5);assert(events.filter(e=>e.source==="recordedRadio").every(e=>e.endAt===null));
console.log("PASS recognized centered radio, independent of positional channels, rejects unknown paths");
