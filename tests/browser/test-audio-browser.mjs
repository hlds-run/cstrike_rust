import { chromium } from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
const { REPLAY_DEM, REPLAY_BSP, REPLAY_CATALOG, REPLAY_ASSETS } = process.env;
assert.ok(REPLAY_DEM && REPLAY_BSP && REPLAY_CATALOG && REPLAY_ASSETS);
const assetRoot =
  "https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean) || [],
});
let page;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__peak = 0;
    window.__starts = 0;
    const C = window.AudioContext || window.webkitAudioContext;
    const orig = C.prototype.createGain;
    C.prototype.createGain = function () {
      const g = orig.call(this),
        connect = g.connect,
        context = this;
      g.connect = function (dest, ...args) {
        if (dest === context.destination) {
          const meter = context.createAnalyser();
          meter.fftSize = 1024;
          connect.call(g, meter);
          const data = new Float32Array(1024);
          setInterval(() => {
            meter.getFloatTimeDomainData(data);
            for (const x of data)
              window.__peak = Math.max(window.__peak, Math.abs(x));
          }, 20);
        }
        return connect.call(g, dest, ...args);
      };
      return g;
    };
    const source = C.prototype.createBufferSource;
    C.prototype.createBufferSource = function () {
      const s = source.call(this),
        start = s.start;
      s.start = function (...args) {
        window.__starts++;
        return start.apply(s, args);
      };
      return s;
    };
  });
  const catalog = JSON.parse(await fs.readFile(REPLAY_CATALOG, "utf8"));let effectRequests=0;
  await page.route(assetRoot + "**", async (route) => {
    const name = route.request().url().slice(assetRoot.length);
    if(name.startsWith("sound/"))effectRequests++;
    // Only the recorded data and approved, enumerated discrete effect samples
    // are served from local inputs; no radio, voice, or soundtrack requests.
    const file =
      name === "manifest.json"
        ? REPLAY_CATALOG
        : name === "maps/de_dust2.bsp"
          ? REPLAY_BSP
          : /^sound\/(weapons|debris|items|doors|plats|buttons|player)\/[a-z0-9_-]+\.wav$/.test(
                name,
              ) && catalog.files[name]
            ? path.join(REPLAY_ASSETS, name)
            : null;
    const body = file ? await fs.readFile(file).catch(() => null) : null;
    return route.fulfill(
      body
        ? {
            body,
            headers: { "Access-Control-Allow-Origin": "*" },
            contentType:
              name === "manifest.json"
                ? "application/json"
                : "application/octet-stream",
          }
        : { status: 404 },
    );
  });
  const base = process.env.REPLAY_URL || "http://127.0.0.1:8782/";
  await page.goto(base);
  await page.locator("#demo").setInputFiles(REPLAY_DEM);
  await page
    .getByText("Stock map loaded; exact historical revision not guaranteed.")
    .waitFor({ timeout: 90000 });
  await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:60000});
  await page.locator("#seek").evaluate(e=>{e.step="any";e.value="1500";e.dispatchEvent(new Event("input",{bubbles:true}));});
  await page.waitForFunction(
    () => document.querySelectorAll(".player").length > 0,
  );
  await page.waitForFunction(()=>document.querySelector("#soundStatus").title!==undefined);
  await page.waitForTimeout(300);
  assert(effectRequests>0,"approved effects should be preloaded before the first audio gesture");
  await page.locator("#play").click();
  await page.waitForFunction(
    () => window.__starts > 0 && window.__peak > 0.0005,
    null,
    { timeout: 20000 },
  );
  await page.waitForTimeout(3000);
  const pcm = await page.evaluate(() => ({
    peak: window.__peak,
    starts: window.__starts,
  }));
  await page.locator("#play").click();
  await page.waitForFunction(
    () => Number(document.querySelector("#soundStatus").dataset.active) === 0,
  );
  await page.locator("#audioSettings summary").click();
  await page.locator("#soundQuality").selectOption("classic");
  assert.equal(await page.locator("#soundStatus").getAttribute("data-profile"),"classic");
  await page.locator("#soundQuality").selectOption("enhanced");
  assert.equal(await page.locator("#soundStatus").getAttribute("data-profile"),"enhanced");
  await page.locator("#soundToggle").click();
  const stopped = await page.evaluate(() => window.__starts);
  await page.locator("#play").click();
  await page.waitForTimeout(1000);
  await page.locator("#play").click();
  assert.equal(await page.evaluate(() => window.__starts), stopped);
  assert.ok(pcm.starts > 2);
  console.log("Historical HLTV actual PCM", pcm);
  // Inspect the audio engine separately through its public class/report API.
  const real = await page.evaluate(
    async ({ catalog }) => {
      const { ReplayAudio } = await import("../../src/browser/audio/replay-audio.js");
      let report;
      const audio = new ReplayAudio((s) => (report = s));
      const paths = [
        "sound/weapons/ak47-1.wav",
        "sound/weapons/scout_fire-1.wav",
        "sound/weapons/debris3.wav",
      ];
      audio.setEvents(
        paths.map((path, i) => ({
          kind: "sound",
          time: i,
          entity: 1,
          channel: 1,
          path,
          pitch: 100,
          volume: 1,
          attenuation: 1,
          origin: [0, 0, 0],
        })),
        0,
      );
      audio.setCatalog(catalog);
      await audio.unlock();
      const samples = await Promise.all(paths.map((p) => audio.get(p)));
      const meta = {
        report,worker:!!audio.resampler&&!audio.resamplerUnavailable,
        decoded: samples.map((s) => ({
          rate: s.buffer.sampleRate,
          duration: s.buffer.duration,
          bits: s.bits,
        })),
      };
      audio.stop();
      await audio.context.close();
      return meta;
    },
    { catalog },
  );
  assert.ok(real.report.outputSampleRate >= 22050);
  assert.deepEqual(
    real.report.sourceFormats.map((v) => [v.rate, v.bits]),
    [
      [11025, 8],
      [22050, 8],
      [22050, 16],
    ],
  );
  assert.ok(
    real.decoded.every(
      (v) => v.rate === real.report.outputSampleRate && v.duration > 0,
    ),
  );
  assert.equal(real.report.outputLimiter, true);
  assert.equal(real.report.profile,"enhanced");
  assert.equal(real.worker,true,"actual resampler worker must be active");
  console.log("Original source and actual browser output format", real);
  const clarity=await page.evaluate(async({catalog,root})=>{
    const {ReplayAudio,stockPcm,resamplePcm,qualityFilter}=await import("../../src/browser/audio/replay-audio.js");
    const a=new ReplayAudio();a.setCatalog(catalog);await a.unlock();
    const tests=[];
    for(const path of ["sound/player/pl_step1.wav","sound/player/sprayer.wav","sound/weapons/ak47-1.wav"]){
      const raw=await fetch(root+path).then(r=>r.arrayBuffer()),pcm=stockPcm(raw),sample=await a.get(path);
      const expected=resamplePcm(pcm.samples,pcm.info.rate,a.context.sampleRate),actual=sample.buffer.getChannelData(0);
      let max=0;for(let i=0;i<actual.length;i++)max=Math.max(max,Math.abs(actual[i]-expected[i]));
      tests.push({path,sourceRate:pcm.info.rate,deviceRate:sample.buffer.sampleRate,max,frames:actual.length,expected:expected.length});
    }
    const rate=48000;
    async function band(profile,hz){
      const ctx=new OfflineAudioContext(1,rate,rate),gain=ctx.createGain(),osc=ctx.createOscillator();
      osc.frequency.value=hz;osc.connect(gain);const q=qualityFilter(ctx,gain,profile);q.output.connect(ctx.destination);osc.start();const rendered=await ctx.startRendering(),v=rendered.getChannelData(0);let sum=0;for(let n=rate/4;n<v.length;n++)sum+=v[n]*v[n];return Math.sqrt(sum/(v.length-rate/4));
    }
    const low=20*Math.log10((await band("enhanced",180))/(await band("classic",180)));
    const high=20*Math.log10((await band("enhanced",4000))/(await band("classic",4000)));
    return {tests,low,high,worker:!!a.resampler&&!a.resamplerUnavailable};
  },{catalog,root:assetRoot});
  assert(clarity.worker);assert(clarity.tests.every(t=>t.max===0&&t.frames===t.expected&&t.deviceRate>=44100));
  assert(Math.abs(clarity.low)<.1&&clarity.high>1.3&&clarity.high<2.1,JSON.stringify(clarity));
  console.log("Actual stock step, spray and gunshot resampling + measured clarity",clarity);

  // Measure the peak guard with the actual authorized, original source WAV
  // in an offline context at the real browser output rate. A single cue
  // should retain its envelope; coincident cues should not hard-clip.
  const peakTest = await page.evaluate(
    async ({ root }) => {
      const bytes = await fetch(root + "sound/weapons/ak47-1.wav").then((r) =>
        r.arrayBuffer(),
      );
      const rate = 44100,
        start = 0.1,
        frames = rate * 2;
      const { connectPeakGuard } = await import("../../src/browser/audio/replay-audio.js");
      async function mix(n, protect) {
        const ctx = new OfflineAudioContext(2, frames, rate);
        const sample = await ctx.decodeAudioData(bytes.slice(0));
        const master = ctx.createGain();
        master.gain.value = 0.55;
        if (protect) connectPeakGuard(ctx, master, ctx.destination);
        else master.connect(ctx.destination);
        for (let i = 0; i < n; ++i) {
          const src = ctx.createBufferSource(),
            gain = ctx.createGain();
          src.buffer = sample;
          gain.gain.value = 248 / 256;
          src.connect(gain);
          gain.connect(master);
          src.start(start);
        }
        const out = (await ctx.startRendering()).getChannelData(0);
        let peak = 0,
          onset = -1;
        for (let i = 0; i < out.length; i++) {
          const v = Math.abs(out[i]);
          peak = Math.max(peak, v);
          if (onset < 0 && v > 0.0002) onset = i;
        }
        return { peak, onset };
      }
      const clean = await mix(1, false),
        guarded = await mix(1, true),
        stacked = await mix(8, false),
        limited = await mix(8, true);
      return {
        clean,
        guarded,
        stacked,
        limited,
        guardDelayMs: ((guarded.onset - clean.onset) * 1000) / rate,
      };
    },
    { root: assetRoot },
  );
  assert.ok(
    peakTest.stacked.peak > 1,
    "Unprotected synthetic crowd should clip",
  );
  assert.ok(
    peakTest.limited.peak <= 1,
    "Peak guard should keep this actual source burst under full scale",
  );
  assert.ok(
    Math.abs(peakTest.clean.peak - peakTest.guarded.peak) < 0.01,
    "Unclipped single effect should remain at the original mix gain",
  );
  assert.ok(
    Math.abs(peakTest.guardDelayMs) < 0.1,
    "Peak guard delay must remain bounded",
  );
  console.log("Actual stock sample peak guard", peakTest);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
