import assert from "node:assert/strict";
import fs from "node:fs";
import {initSync,Replay,map_geometry_with_samples} from "../../src/browser/playback/pkg/cstrike_web.js";
import {HudTimeline} from "../../src/browser/hud/replay-hud.js";
import {radarDisplay,radarRoundBoundaries,radarRoundCutoff,radarUtilityState} from "../../src/browser/radar/replay-radar.js";
assert.deepEqual(radarDisplay("auto",false),{size:"small",mode:"full"});
assert.deepEqual(radarDisplay("auto",true),{size:"off",mode:"off"});
assert.deepEqual(radarDisplay("small"),{size:"small",mode:"compact"});
assert.deepEqual(radarDisplay("large"),{size:"large",mode:"full"});
assert.deepEqual(radarDisplay("off"),{size:"off",mode:"off"});
const timeline={roundStarts:[{time:100},{time:130}],events:[{time:115,kind:"hudReset",slot:1},{time:125,kind:"roundOutcome",result:"RESTART"}]};
const boundaries=radarRoundBoundaries(timeline);
assert.deepEqual(boundaries,[100,125,130]);assert.equal(radarRoundCutoff(boundaries,123,120),120);
assert.equal(radarRoundCutoff(boundaries,123,125),100);
const effects=[
 {time:100,origin:[0,0,0],kind:"smokeGrenade",life:30,radius:180,entity:50},
 {time:110,origin:[50,50,0],kind:"flashDeployment"},
 {time:110,origin:[100,100,10],kind:"explosion",sprite:"sprites/fexplo.spr"},
 {time:110,origin:[120,100,20],kind:"explosion",sprite:"sprites/eexplo.spr"},
 {time:110,origin:[120,100,20],kind:"smoke",sprite:"sprites/steam1.spr"}
];
const get=(t,cutoff)=>radarUtilityState(effects,[],[],t,cutoff);
assert.deepEqual(get(110.05,100).markers.map(e=>e.kind).sort(),["flash","he","smoke"]);
assert.equal(get(110.05,100).markers.find(e=>e.kind==="he").origin[0],110);
assert(get(111,100).markers.find(e=>e.kind==="flash").alpha<get(110.05,100).markers.find(e=>e.kind==="flash").alpha);
assert(get(111,100).markers.find(e=>e.kind==="he").alpha<get(110.05,100).markers.find(e=>e.kind==="he").alpha);
assert.deepEqual(get(113,100).markers.map(e=>e.kind),["smoke"]);
assert.deepEqual(get(111,111).markers,[]);
assert.deepEqual(get(130,100).markers,[]);
const entity={slot:50,origin:[0,0,0],model:"models/w_smokegrenade.mdl"};
const path={slot:50,model:entity.model,points:[[99,[0,0,0]],[101,[1,1,1]]]};
assert(!radarUtilityState([], [entity], [path],101,100,101).projectiles.length);
assert(!radarUtilityState([], [entity], [],101,100,99).projectiles.length);
assert(!radarUtilityState(effects, [entity], [],101,100,101).projectiles.length);
assert.equal(radarUtilityState([], [entity],[],101,100,101).projectiles.length,1);
if(process.env.REPLAY_DEM){
  initSync({module:fs.readFileSync(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
  const r=new Replay(fs.readFileSync(process.env.REPLAY_DEM));while(!r.step(256)){}
  const meta=JSON.parse(r.metadata()),tl=new HudTimeline(JSON.parse(r.events())),fx=JSON.parse(r.effect_events()),boundaries=radarRoundBoundaries(tl);
  const oldSmoke=fx.find(e=>e.kind==="smokeGrenade"&&boundaries.some(t=>t>e.time&&t<e.time+29));
  assert(oldSmoke,"Expected a real smoke just before round transition");
  const reset=boundaries.find(t=>t>oldSmoke.time&&t<oldSmoke.time+29);
  const before=JSON.parse(r.frame(reset-.02)),after=JSON.parse(r.frame(reset+.02));
  const utility=f=>radarUtilityState(f.effects,f.entities,f.trails,f.time,radarRoundCutoff(boundaries,f.time,f.roundResetTime),f.sampleTime);
  assert(utility(before).markers.some(e=>e.kind==="smoke"&&e.time===oldSmoke.time));
  assert(after.effects.some(e=>e.kind==="smokeGrenade"&&e.time===oldSmoke.time),"fixture should contain stale decoder receipt");
  assert(!utility(after).markers.some(e=>e.time===oldSmoke.time));
  assert.deepEqual(utility(JSON.parse(r.frame(reset-.02))),utility(before));
  const flash=fx.find(e=>e.kind==="flashDeployment"),he=fx.find(e=>e.kind==="explosion"&&e.sprite==="sprites/fexplo.spr");
  assert(utility(JSON.parse(r.frame(flash.time+.05))).markers.some(e=>e.kind==="flash"));
  const blast=utility(JSON.parse(r.frame(he.time+.05))).markers.filter(e=>e.kind==="he");
  assert(blast.some(e=>e.time===he.time));
  console.log("Actual",meta.map,"smoke",oldSmoke.time,"round reset",reset,"flash",flash.time,"HE",he.time);
  if(process.env.REPLAY_BSP){
    const geometry=JSON.parse(map_geometry_with_samples(fs.readFileSync(process.env.REPLAY_BSP),r.overview_seeds(),meta.mapCrc));
    const b=geometry.sites.find(s=>s.label==="B"),a=geometry.sites.find(s=>s.label==="A");
    if(process.env.REQUIRE_FOOTPRINT){assert.equal(b.footprint.length,1);assert.equal(b.footprint[0].length,5);assert(b.footprint[0].some(p=>p[0]===-1728&&p[1]===2784));assert.equal(a.footprint.length,1);assert.equal(a.footprint[0].length,4);}
    console.log("B footprint",b?.footprint,"A footprint",a?.footprint);
  }
  r.free();
}
console.log("PASS radar modes, round-scoped and seek-deterministic grenade markers, fading, projectile validation and blast-pair merge.");
