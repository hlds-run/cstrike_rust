import {
  ReplayAudio,
  pcmGain,
  effectGain,
  stockPcm,
  resamplePcm,
  prepareEffects,
  readWavInfo,
  stereoGain,
} from "../../src/browser/audio/replay-audio.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const a = "sound/weapons/ak47-1.wav";
const dry = "sound/weapons/dryfire_rifle.wav";
const base = {
  time: 1,
  kind: "sound",
  entity: 2,
  channel: 1,
  origin: [0, -100, 0],
  path: a,
  volume: 1,
  attenuation: 1,
  pitch: 100,
};
const queue = prepareEffects([
  { ...base, path: dry },
  { ...base, source: "clientEvent" },
  { ...base, time: 2 },
  { ...base, time: 2, path: dry },
  { ...base, time: 2, entity: 3, channel: 0 },
  { ...base, time: 2, entity: 3, channel: 0 },
  { ...base, time: 2, entity: 4, static: true },
  { ...base, time: 2, entity: 4, static: true },
  { ...base, time: 2.5, pitch: 0 },
  { time: 3, kind: "stop", entity: 2, channel: 1 },
]);
assert.equal(queue.raw.length, 10);
assert.equal(queue.coalesced, 2);
assert.equal(queue.invalidPitch, 1);
assert.deepEqual(
  queue.events.slice(0, 2).map((e) => [e.path, e.time, e.endAt]),
  [
    [dry, 1, 2],
    [dry, 2, 3],
  ],
);
assert.equal(queue.events.filter((e) => e.channel === 0).length, 2);
assert.equal(queue.events.filter((e) => e.static).length, 2);
assert.equal(pcmGain(1.8, 8), 248 / 256);
assert.equal(pcmGain(1.8, 16), 459 / 256);
assert.equal(pcmGain(0, 8), 0);
assert.equal(effectGain(.01,8,"enhanced"),.01);assert.equal(effectGain(.01,8,"classic"),0);assert.equal(effectGain(1.8,8,"enhanced"),1);
assert.deepEqual(
  stereoGain(base, { slot: 1, origin: [0, 0, 0], angles: [0, 0, 0] }),
  [0, 1.8],
);
assert.deepEqual(
  stereoGain(
    { ...base, origin: [0, 0, -100] },
    { slot: 1, origin: [0, 0, 0], angles: [0, 0, 90] },
  ),
  [0, 1.8],
);

// Small synthetic stock PCM header to exercise actual WAV metadata parsing.
const wav = new ArrayBuffer(44 + 22050),
  d = new DataView(wav);
for (const [at, id] of [
  [0, "RIFF"],
  [8, "WAVE"],
  [12, "fmt "],
  [36, "data"],
])
  [...id].forEach((ch, i) => d.setUint8(at + i, ch.charCodeAt(0)));
d.setUint32(4, wav.byteLength - 8, true);
d.setUint32(16, 16, true);
d.setUint16(20, 1, true);
d.setUint16(22, 1, true);
d.setUint32(24, 22050, true);
d.setUint32(28, 22050, true);
d.setUint16(32, 1, true);
d.setUint16(34, 8, true);
d.setUint32(40, 22050, true);
assert.deepEqual(readWavInfo(wav), {
  rate: 22050,
  bits: 8,
  channels: 1,
  loop: null,
});

// Exact sample duration, deterministic anti-imaging and anti-aliasing.
const pcm=stockPcm(wav);assert.equal(pcm.samples.length,22050);
const output=resamplePcm(pcm.samples,22050,48000);assert.equal(output.length,48000);
function tone(rate,hz){return Float32Array.from({length:rate},(_,n)=>Math.sin(2*Math.PI*hz*n/rate)*.5);}
function level(samples,rate,hz){let re=0,im=0,len=0;for(let i=rate/20|0;i<samples.length-(rate/20|0);i++){const a=2*Math.PI*hz*i/rate;re+=samples[i]*Math.cos(a);im+=samples[i]*Math.sin(a);len++;}return 2*Math.hypot(re,im)/len;}
const up=resamplePcm(tone(11025,2000),11025,48000);
assert(Math.abs(level(up,48000,2000)-.5)<.004);
assert(level(up,48000,9025)<.0005,'upsampling image suppressed');
const down=resamplePcm(tone(48000,16000),48000,22050);
assert(level(down,22050,6050)<.0005,'downsample alias suppressed');
assert.equal(resamplePcm(up,48000,48000),up);
console.log("PASS band-limited stock PCM and smooth gain",level(up,48000,2000),level(up,48000,9025),level(down,22050,6050));

// Exercise actual scheduling math with a deterministic fake audio device.
// Node state is observed directly; browser PCM is tested separately.
const report = [];
const replay = new ReplayAudio((s) => report.push(s));
replay.setQuality("classic");
const gain = () => ({
  gain: {
    value: 0,
    setTargetAtTime() {},
    setValueAtTime(v) {
      this.value = v;
    },
  },
  connect() {},
  disconnect() {},
});
const started = [];
replay.setEvents(
  [
    { ...base, time: 1 },
    { ...base, time: 1.1 },
    { time: 1.2, kind: "stop", entity: 2, channel: 1 },
  ],
  1,
);
replay.setCatalog({ files: { [a]: { bytes: 100 } } });
replay.context = {
  state: "running",
  currentTime: 10,
  sampleRate: 48000,
  createBufferSource() {
    const v = {
      playbackRate: {
        value: 0,
        setValueAtTime(x) {
          this.value = x;
        },
      },
      connect() {},
      disconnect() {},
      start(at, offset) {
        this.at = at;
        this.offset = offset;
        started.push(this);
      },
      stop(at) {
        this.stopAt = at;
      },
    };
    return v;
  },
  createGain: gain,
  createChannelMerger: () => ({ connect() {}, disconnect() {} }),
};
replay.master = gain();
replay.updateListener(
  { slot: 2, origin: [0, 0, 0], angles: [0, 0, 0] },
  new Map(),
);
replay.cache.set(a, {
  buffer: { duration: 1, sampleRate: 48000 },
  loop: null,
  bits: 8,
  cost: 10,
});
replay.schedule(1.2, 1, 1);
assert.equal(started.length, 2);
assert.equal(started[0].at, 10);
assert(Math.abs(started[0].stopAt - 10.1) < 1e-10);
assert(Math.abs(started[1].at - 10.1) < 1e-10);
assert(Math.abs(started[1].stopAt - 10.2) < 1e-10);
assert.equal([...replay.voices][0].left.gain.value, 248 / 256);
assert.equal(report.at(-1).effectiveAvailable, 2);
assert.equal(report.at(-1).outputSampleRate, 48000);
replay.stop(1.5);
assert.equal(replay.voices.size, 0);

// Real fixture input is decoded JSON from an actual local DEM; stock WAV
// files are caller-supplied approved resources, never redistributed.
if (process.argv[2]) {
  const raw = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const actual = prepareEffects(raw);
  assert.equal(actual.raw.length, 34594);
  assert.equal(actual.coalesced, 1725);
  assert.equal(actual.events.length, 32869);
  const conflict = actual.events.find(
    (e) => e.time === 1867.089599609375 && e.entity === 3 && e.channel === 1,
  );
  assert.equal(conflict.path, dry);
  console.log("Historical HLTV:", {
    recorded: actual.raw.length,
    coalesced: actual.coalesced,
    effective: actual.events.length,
  });
  if (process.argv[3]) {
    const formats = new Map(),
      paths = new Set(actual.raw.map((e) => e.path).filter(Boolean));
    for (const p of paths) {
      const buf = fs.readFileSync(path.join(process.argv[3], p));
      const info = readWavInfo(
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      );
      assert.ok(info, p);
      const key = [info.rate, info.bits, info.channels].join("/");
      formats.set(key, (formats.get(key) || 0) + 1);
    }
    assert.equal(paths.size, 69);
    assert.deepEqual(Object.fromEntries(formats), {
      "22050/8/1": 53,
      "11025/8/1": 11,
      "22050/16/1": 5,
    });
    console.log("Original source PCM formats:", Object.fromEntries(formats));
  }
}
console.log(
  "PASS actual source format, native PCM gain, channel replacement, timing and stop.",
);
