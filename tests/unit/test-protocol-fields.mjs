import assert from "node:assert/strict";
import {ProtocolFieldIndex} from "../../src/browser/review/replay-protocol-fields.js";
const index=new ProtocolFieldIndex();
index.ingestEvents([
 {time:10,messageKey:"66:x",message:"DeathMsg",killer:1,victim:2},
 {time:10,messageKey:"66:x",message:"DeathMsg",killer:3,victim:4},
 {time:10,messageKey:"66:x",message:"DeathMsg",killer:5,victim:6}
]);
const page={times:[10,10],ordinals:[1,2],sameTimeCounts:[3,3]};
const detail=index.details("User","66:x",page);
assert.equal(detail[0].match,"indexedOccurrence");assert.equal(detail[0].records[0].fields.killer,3);assert.equal(detail[1].records[0].fields.killer,5);
const grouped=index.details("User","66:x",{times:[10],ordinals:[0],sameTimeCounts:[4]})[0];
assert.equal(grouped.match,"sameTimestamp");assert.equal(grouped.records.length,3);assert.equal(grouped.indexed,4);
assert.equal(index.details("User","66:x",{times:[9]})[0].match,"unavailable");
index.ingestDirector([{time:20,kind:"MESSAGE",excluded:true,source:"svc_director",text:"never output this"}]);
const excluded=index.details("Director","6",{times:[20],ordinals:[0],sameTimeCounts:[1]})[0];
assert.deepEqual(excluded.records[0].fields,{kind:"MESSAGE",excluded:true});assert(!JSON.stringify(excluded).includes("never output this"));
index.ingestClient([{time:30,packetTime:28,eventIndex:2,serviceId:3,argumentsPresent:false,packetEntityIndex:4,delay:2}]);
assert.equal(index.details("Client event","2",{times:[30],ordinals:[0],sameTimeCounts:[1]})[0].records[0].fields.packetEntityIndex,4);
assert.equal(index.details("Service","3",{times:[28],ordinals:[0],sameTimeCounts:[1]})[0].match,"sameTimestamp");
index.ingestSounds([{time:40,serviceId:6,kind:"sound",resourceExcluded:true,resourceKind:"sentence",resourceIndex:4,path:null}]);
assert(index.details("Service","6",{times:[40],ordinals:[0],sameTimeCounts:[1]})[0].records[0].notes.some(s=>s.includes("omitted")));
console.log("PASS exact indexed ordinals, same-time grouping, excluded content, separate packet and event times");
