import { HudTimeline, eventIndex, latestEvent } from "../../src/browser/hud/replay-hud.js";
import { isEffectPath, stereoGain } from "../../src/browser/audio/replay-audio.js";
import assert from "node:assert/strict";
const events = [
  { time: 0, kind: "team", slot: 1, team: "CT" },
  { time: 0, kind: "score", team: "CT", score: 0 },
  { time: 0, kind: "health", slot: 1, health: 100 },
  { time: 5, kind: "health", slot: 1, health: 40 },
  { time: 5.1, kind: "death", victim: 1, killer: 2, headshot: true },
  { time: 6, kind: "roundOutcome", result: "TERRORIST" },
  { time: 6.1, kind: "score", team: "TERRORIST", score: 1 },
  ...Array.from({ length: 1000 }, (_, i) => ({
    time: 10 + i,
    kind: "health",
    slot: 1,
    health: i % 101,
  })),
];
const hud = new HudTimeline(events);
assert.equal(hud.at(4).health[1], 100);
assert.equal(hud.at(5).health[1], 40);
assert.equal(hud.at(5.05).deaths.length, 0);
assert.equal(hud.at(5.1).deaths.length, 1);
assert.equal(hud.at(6).roundEnd, null);
assert.equal(hud.at(800).health[1], 790 % 101);
assert.equal(hud.at(4).health[1], 100);
assert.equal(hud.at(5.1).deaths[0].headshot, true);
assert.equal(hud.rounds.length, 1);
const index = eventIndex([
  { slot: 4, time: 9, sequence: 5 },
  { slot: 4, time: 3, sequence: 2 },
]);
assert.equal(latestEvent(index, 4, 2), null);
assert.equal(latestEvent(index, 4, 3).sequence, 2);
assert.equal(latestEvent(index, 4, 9).sequence, 5);
for (const p of [
  "radio/ctwin.wav",
  "sound/music/theme.wav",
  "sound/player/die1.wav",
  "sound/weapons/../a.wav",
])
  assert.equal(isEffectPath(p), false);
assert(isEffectPath("sound/player/pl_step1.wav"));
assert(isEffectPath("sound/weapons/ak47-1.wav"));
const event = { entity: 2, origin: [0, -100, 0], volume: 1, attenuation: 1 };
assert.deepEqual(
  stereoGain(event, { slot: 2, origin: [0, 0, 0], angles: [0, 0, 0] }),
  [1, 1],
);
assert.deepEqual(
  stereoGain(event, { slot: 1, origin: [0, 0, 0], angles: [0, 0, 0] }),
  [0, 1.8],
);
assert.deepEqual(
  stereoGain(event, { slot: 1, origin: [0, 1000, 0], angles: [0, 0, 0] }),
  [0, 0],
);
console.log(
  "PASS timeline checkpoints, no early event, rewind, actual round outcome, camera cue lookup, effect allowlist, native stereo curve",
);
