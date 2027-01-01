import assert from "node:assert/strict";
import {shortcutKey as key} from "../../src/browser/ui/replay-shortcuts.js";
const cyr="фисвуапршолдьтщзйкыегмцчня";
for(const [i,t] of Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").entries()){
 for(const shiftKey of [true,false])assert.equal(key({code:"Key"+t,key:shiftKey?cyr[i].toUpperCase():cyr[i],shiftKey}),t.toLowerCase());
}
assert.equal(key({code:"Comma",key:"б"}),",");
assert.equal(key({code:"Period",key:"Ю",shiftKey:true}),">");
assert.equal(key({code:"BracketLeft",key:"х"}),"[");
assert.equal(key({code:"BracketRight",key:"ъ"}),"]");
assert.equal(key({code:"Slash",key:".",shiftKey:false}),"/");
assert.equal(key({code:"Slash",key:",",shiftKey:true}),"?");
assert.equal(key({code:"Digit1",key:"1"}),"1");
assert.equal(key({code:"Digit1",key:"!",shiftKey:true}),"");
assert.equal(key({code:"Numpad0",key:"0"}),"0");
assert.equal(key({code:"Escape",key:"Escape"}),"escape");
assert.equal(key({key:"x"}),"x");
console.log("PASS physical Latin shortcut mapping independent of typed character");
