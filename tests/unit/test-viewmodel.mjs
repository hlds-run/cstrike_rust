// Run with Playwright, a locally served built Replay Lab, and authorized local
// Dust II BSP/WAD plus v_ak47/p_ak47 models. No game assets are bundled.
import { chromium } from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";

const { REPLAY_BSP, REPLAY_WAD, REPLAY_ASSETS, REPLAY_CATALOG } = process.env;
assert.ok(REPLAY_BSP && REPLAY_WAD && REPLAY_ASSETS && REPLAY_CATALOG,
  "Provide local authorized BSP, WAD, models directory root and catalog.");
const backend = process.env.BACKEND || "webgpu";
assert.ok(["webgpu", "webgl2"].includes(backend));
const options = process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean) || [];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: options,
});
try {
  const page = await browser.newPage({ viewport: { width: 830, height: 530 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const root = "https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
  await page.route(root + "**", async r => {
    const name = r.request().url().slice(root.length);
    const file = name === "manifest.json" ? REPLAY_CATALOG :
      /^models\/[pv]_ak47\.mdl$/.test(name) ? path.join(REPLAY_ASSETS, name) : null;
    return r.fulfill(file ? {
      body: await fs.readFile(file),
      contentType: name === "manifest.json" ? "application/json" : "application/octet-stream",
      headers: { "Access-Control-Allow-Origin": "*" },
    } : { status: 404 });
  });
  const base = process.env.REPLAY_URL || "http://127.0.0.1:8765/";
  for (const [url, file] of [["fixture.bsp", REPLAY_BSP], ["fixture.wad", REPLAY_WAD]])
    await page.route(new URL(url, base).href, r => fs.readFile(file).then(body => r.fulfill({ body })));
  await page.goto(base);
  await page.evaluate(async ({ backend, root }) => {
    document.body.innerHTML = '<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
    const api = await import("../../src/browser/render/view3d.js");
    const manifest = await fetch(root + "manifest.json").then(r => r.json());
    const bsp = await fetch("./fixture.bsp").then(r => r.arrayBuffer());
    const wad = await fetch("./fixture.wad").then(r => r.arrayBuffer());
    const view = await api.createView(document.querySelector("#testCanvas"), "de_dust2", bsp, wad, null, manifest, backend);
    if (view.backend !== backend) throw Error("Unexpected backend: " + view.backend);
    const target = { slot: 1, origin: [-735, -800, 164], angles: [0, 0, 0], solid: 2, health: 100, weapon: "models/p_ak47.mdl", fov: 90 };
    await view.loadModels([target], [], () => true);
    window.drawPose = (pitch, yaw, arm) => view.render({
      time: 10, players: [{ ...target, angles: [-pitch / 3, yaw, 0], weapon: arm ? target.weapon : null }], entities: [],
    }, 1, false);
  }, { backend, root });
  // Difference against the exact same camera with no viewmodel isolates actual
  // rendered model pixels from arbitrary BSP geometry, lighting and sky.
  const poses = [[0, 0], [55, 30], [-63, 210], [88, 90], [0, 180]];
  let baseline;
  for (const [pitch, yaw] of poses) {
    const captures = [];
    for (const arm of [false, true]) {
      await page.evaluate(([pitch, yaw, arm]) => window.drawPose(pitch, yaw, arm), [pitch, yaw, arm]);
      await page.waitForTimeout(100);
      captures.push((await page.locator("#testCanvas").screenshot()).toString("base64"));
    }
    const result = await page.evaluate(async captures => {
      const decode = async data => {
        const image = new Image();
        image.src = "data:image/png;base64," + data;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return { width: image.width, height: image.height, bytes: ctx.getImageData(0, 0, image.width, image.height).data };
      };
      const [a, b] = await Promise.all(captures.map(decode));
      let minX=a.width, minY=a.height, maxX=0, maxY=0, pixels=0;
      for(let y=0;y<a.height;y++) for(let x=0;x<a.width;x++) {
        const i=(y*a.width+x)*4;
        const d=.299*Math.abs(a.bytes[i]-b.bytes[i])+.587*Math.abs(a.bytes[i+1]-b.bytes[i+1])+.114*Math.abs(a.bytes[i+2]-b.bytes[i+2]);
        if(d<=8)continue;
        minX=Math.min(minX,x); minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);pixels++;
      }
      return { bounds:[minX,minY,maxX,maxY],pixels };
    }, captures);
    assert.ok(result.pixels > 25000, "Weapon missing or clipped: " + JSON.stringify(result));
    baseline ??= result;
    assert.ok(result.bounds.every((v,i)=>Math.abs(v-baseline.bounds[i])<=7), "Weapon drifts in screen space: " + JSON.stringify({ pitch,yaw,result,baseline }));
    assert.ok(result.pixels / baseline.pixels > .8, "Unexpected weapon occlusion");
    console.log(backend, pitch, yaw, result);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
