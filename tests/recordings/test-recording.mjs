import { initSync, Replay } from "../../src/browser/playback/pkg/cstrike_web.js";
import { HudTimeline } from "../../src/browser/hud/replay-hud.js";
import fs from "node:fs";
import assert from "node:assert/strict";
const fixture = process.argv[2];
if (!fixture)
  throw Error("Usage: node web/test-recording.mjs /path/to/recording.dem");
initSync({
  module: fs.readFileSync(
    new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm", import.meta.url),
  ),
});
const replay = new Replay(fs.readFileSync(fixture));
while (!replay.step(256)) {}
const meta = JSON.parse(replay.metadata()),
  events = JSON.parse(replay.events());
const sounds = JSON.parse(replay.sound_events()),
  clientEvents = JSON.parse(replay.client_events());
const hud = new HudTimeline(events);
assert(meta.frames > 0 && meta.end > meta.start);
let previous = null,
  interpolated = 0,
  samples = 0;
const start = Math.max(
  meta.start,
  Math.min(meta.end - 6, meta.start + (meta.end - meta.start) * 0.5),
);
for (let t = start; t < Math.min(start + 6, meta.end); t += 0.01) {
  const f = JSON.parse(replay.frame(t));
  assert(f.sampleTime <= t + 1e-8, "discrete sample cannot be from the future");
  if (previous?.sampleTime === f.sampleTime) {
    for (const p of f.players) {
      const old = previous.players.find((p0) => p0.slot === p.slot);
      if (old && old.origin.some((a, i) => Math.abs(a - p.origin[i]) > 1e-4))
        interpolated++;
    }
  }
  previous = f;
  samples++;
}
const sample = meta.start + (meta.end - meta.start) * 0.5;
const expected = JSON.parse(replay.frame(sample));
replay.frame(meta.end);
assert.deepEqual(JSON.parse(replay.frame(sample)), expected);
const first = hud.at(sample);
const state = JSON.stringify(first);
hud.at(meta.end);
assert.equal(JSON.stringify(hud.at(sample)), state);
console.log({
  meta,
  events: events.length,
  kills: events.filter((e) => e.kind === "death").length,
  roundMarkers: hud.rounds.length,
  sounds: sounds.length,
  clientEvents: clientEvents.length,
  samples,
  interpolated,
});
replay.free();
