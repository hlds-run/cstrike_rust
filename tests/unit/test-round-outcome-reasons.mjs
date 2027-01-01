import assert from "node:assert/strict";
import {HudTimeline,replayTimelineSegments} from "../../src/browser/hud/replay-hud.js";
import {roundOutcomeTitle} from "../../src/browser/ui/replay-ui.js";

const event=(time,kind,fields={})=>({time,kind,...fields});
const e=[event(0,"score",{team:"CT",score:0}),event(0,"score",{team:"TERRORIST",score:0}),
...[[1,"CT"],[2,"TERRORIST"],[3,"TERRORIST"]].flatMap(([slot,team])=>[event(0,"identity",{slot,userId:slot,connected:true}),event(0,"team",{slot,team}),event(0,"attributes",{slot,flags:0})])];
let n=0,scoreCT=0,scoreT=0;
function round(token,result,reason,evidence=[]){
  n++;const start=(n-1)*100,end=start+99;
  e.push(event(start+1,"roundTime",{seconds:90}),...evidence.map(([offset,kind,fields])=>event(start+offset,kind,fields)));
  if(result==="CT")e.push(event(end,"score",{team:result,score:++scoreCT}));
  if(result==="TERRORIST")e.push(event(end,"score",{team:result,score:++scoreT}));
  // A score update can precede the informative token by a fraction of a packet.
  if(token)e.push(event(end+.05,"roundOutcome",{result,token}));
  return reason;
}
const expected=[
 round("#CTs_Win","CT","elimination",[[10,"death",{killer:1,victim:2}],[10,"attributes",{slot:2,flags:1}],[99,"death",{killer:1,victim:3}],[99,"attributes",{slot:3,flags:1}]]),
 round("#CTs_Win","CT","unknown",[[2,"attributes",{slot:2,flags:0}],[2,"attributes",{slot:3,flags:0}]]),
 round("#Bomb_Defused","CT","bomb-defused"),
 round("#Target_Bombed","TERRORIST","bomb-exploded"),
 round("#Target_Saved","CT","time-expired"),
 round("#All_Hostages_Rescued","CT","hostages-rescued"),
 round("#Hostages_Not_Rescued","TERRORIST","hostages-not-rescued"),
 round("#VIP_Escaped","CT","vip-escaped"),
 round("#VIP_Assassinated","TERRORIST","vip-killed"),
 round("#Terrorists_Escaped","TERRORIST","terrorists-escaped"),
 round("#CTs_PreventEscape","CT","escape-prevented"),
 round("#Terrorists_Not_Escaped","CT","escape-failed"),
 round(null,"CT","unknown"),
 round("#Round_Draw","DRAW","draw"),
 round("#CTs_Win","CT","unknown",[[2,"attributes",{slot:2,flags:0}],[2,"attributes",{slot:3,flags:0}],[99,"death",{victim:3,killer:1}],[99,"attributes",{slot:3,flags:1}]]),
 round("#CTs_Win","CT","unknown",[[2,"attributes",{slot:2,flags:1}],[2,"attributes",{slot:3,flags:0}],[99,"death",{victim:3,killer:1}],[99,"attributes",{slot:3,flags:1}]]),
 // Contradictory specific tokens should never silently select one.
 round("#Bomb_Defused","CT","unknown",[[99.1,"roundOutcome",{result:"CT",token:"#Target_Saved"}]]),
];
const timeline=new HudTimeline(e);
const current=timeline.at(3),before=JSON.stringify(current),index=timeline.index,ref=timeline.state;
const segments=replayTimelineSegments(timeline,0,n*100);
assert.deepEqual(segments.map(r=>r.reason),expected);
assert.equal(timeline.index,index);assert.strictEqual(timeline.state,ref);assert.equal(JSON.stringify(current),before);
assert.match(roundOutcomeTitle({number:7,result:"CT",reason:"bomb-defused"}),/Round 7.*Counter-Terrorists.*Bomb defused/);
assert.match(roundOutcomeTitle({number:8,result:"TERRORIST",reason:"unknown"}),/reason not recorded/i);
assert.match(roundOutcomeTitle({number:9,result:null}),/Incomplete/i);
console.log("PASS explicit outcome tokens, duplicated score/message reasons, fully corroborated elimination, incomplete/stale/contradictory evidence unknown, and pure historical state read");
