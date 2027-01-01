import fs from 'node:fs'; import assert from 'node:assert/strict'; import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){}
const sounds=JSON.parse(r.sound_events()),smokes=sounds.filter(x=>x.path==='sound/weapons/sg_explode.wav'),flashes=sounds.filter(x=>/sound\/weapons\/flashbang-[12]\.wav/.test(x.path));
assert(smokes.length>20&&flashes.length>20);
const effects=JSON.parse(r.effect_events()),clouds=effects.filter(x=>x.kind==='smokeGrenade'),recordedFlashes=effects.filter(x=>x.kind==='flashDeployment');
assert(clouds.length>=smokes.length-2);assert(recordedFlashes.length>=flashes.length-2);
assert(JSON.parse(r.effect_assets()).some(e=>e.sprite==='sprites/gas_puff_01.spr'));
const s=smokes[0],slot=s.entity,t=s.time,frame=n=>JSON.parse(r.frame(n));
const before=frame(t-.1),after=frame(t+.4),later=frame(t+1.5),long=frame(t+12),expired=frame(t+31);
assert(before.trails.some(q=>q.slot===slot&&q.model.includes('smoke')));
assert(!before.effects.some(e=>e.kind==='smokeGrenade'&&e.entity===slot));
const track=after.trails.find(q=>q.slot===slot&&q.model.includes('smoke'));
assert(track); assert.equal(track.deployed,t);assert(Math.abs(track.points.at(-1)[0]-t)<.0001);
assert.deepEqual(track.points.at(-1)[1],s.origin);assert(!later.trails.some(q=>q.slot===slot&&q.model.includes('smoke')));
assert(after.effects.some(e=>e.kind==='smokeGrenade'&&e.entity===slot));
assert(long.effects.some(e=>e.kind==='smokeGrenade'&&e.time===t));
assert(!expired.effects.some(e=>e.kind==='smokeGrenade'&&e.time===t));
assert.deepEqual(frame(t+.4).trails,after.trails);
const first=flashes[0],f=frame(first.time+.1),event=f.effects.find(e=>e.kind==='flashDeployment'&&e.time===first.time);
assert(event?.actors?.length>0);assert.equal(f.flash,null);
console.log('PASS',clouds.length,'smoke deployments;',recordedFlashes.length,'flash sounds; smoke trail ends at',s.origin,'event',t,'actor poses',event.actors.length,'no claimed ScreenFade');
r.free()
