import assert from 'node:assert/strict';import {replayHeaderMode} from '../../src/browser/ui/replay-ui.js';
assert.equal(replayHeaderMode(null,[]),'match');assert.equal(replayHeaderMode({hltv:true},[]),'match');assert.equal(replayHeaderMode({hltv:false},[{kind:'team',team:'CT'},{kind:'score',team:'CT',score:0},{kind:'roundOutcome',result:'DRAW'}]),'pov');
assert.equal(replayHeaderMode({hltv:false},[{kind:'team',team:'CT'},{kind:'team',team:'TERRORIST'}]),'match');assert.equal(replayHeaderMode({hltv:false},[{kind:'score',team:'CT',score:1}]),'match');assert.equal(replayHeaderMode({hltv:false},[{kind:'roundOutcome',result:'TERRORIST'}]),'match');assert.equal(replayHeaderMode({hltv:false},[{kind:'team',team:'SPECTATOR'},{kind:'roundOutcome',result:'RESTART'}]),'pov');console.log('PASS contextual match/POV header without invented match state');
assert.equal(replayHeaderMode({hltv:true,gameDir:"valve"},[]),"pov");
assert.equal(replayHeaderMode({hltv:true,gameDir:"cstrike"},[]),"match");
assert.equal(replayHeaderMode({hltv:true,gameDir:"tfc"},[]),"pov");
