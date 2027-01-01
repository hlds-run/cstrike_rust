// Browser integration/benchmark using a local historical HLTV demo and the
// existing approved asset catalog. No network media other than authorized
// local fixtures and no game assets are bundled.
import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const { REPLAY_DEM, REPLAY_BSP, REPLAY_WAD, REPLAY_ASSETS, REPLAY_CATALOG } =
  process.env;
assert.ok(
  REPLAY_DEM && REPLAY_BSP && REPLAY_WAD && REPLAY_ASSETS && REPLAY_CATALOG,
);
const backend = process.env.BACKEND || "webgpu";
const base = process.env.REPLAY_URL || "http://127.0.0.1:8080/";
const assetRoot =
  "https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean) || [],
});
const routeAssets = async (page) =>
  page.route(assetRoot + "**", async (route) => {
    const name = route.request().url().slice(assetRoot.length);
    const local =
      name === "manifest.json"
        ? REPLAY_CATALOG
        : name === "maps/de_dust2.bsp"
          ? REPLAY_BSP
          : name === "maps/de_dust2.wad"
            ? REPLAY_WAD
            : /^(gfx\/env\/des[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[pvw]_[a-z0-9_]+\.mdl)$/.test(
                  name,
                )
              ? path.join(REPLAY_ASSETS, name)
              : null;
    const body = local ? await fs.readFile(local).catch(() => null) : null;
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
async function open(page) {
  await routeAssets(page);
  await page.goto(base);
  await page.locator("#demo").setInputFiles(REPLAY_DEM);
  await page
    .getByText("Stock map loaded; exact historical revision not guaranteed.")
    .waitFor({ timeout: 90000 });
  await page.locator("#seek").fill("1500");
  await page.waitForFunction(
    () => document.querySelectorAll(".player").length > 0,
  );
  await page.locator("#audioSettings summary").click();
  if ((await page.locator("#soundToggle").innerText()) === "Sound on")
    await page.locator("#soundToggle").click();
  await page.locator("#audioSettings summary").click();
  await page.locator("#view3").click();
  await page.waitForFunction(
    () => Number(document.querySelector("#view3d").dataset.renderedModels) > 8,
    null,
    { timeout: 60000 },
  );
}
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  for (const thread of ["worker", "main"]) {
    if (thread === "main") {
      await page.locator("#observerSettings summary").click();
      await page.locator("#renderThread").selectOption("main");
      await page.locator("#observerSettings summary").click();
      await page.waitForFunction(
        () =>
          Number(document.querySelector("#view3d").dataset.renderedModels) > 8,
        null,
        { timeout: 60000 },
      );
    }
    assert.equal(
      await page.locator("#view3d").getAttribute("data-thread"),
      thread,
    );
    assert.equal(
      await page.locator("#view3d").getAttribute("data-backend"),
      backend,
    );
    await page.locator("#seek").fill("1500");
    await page.waitForFunction(
      () =>
        Number(document.querySelector("#view3d").dataset.replayFrameTime) >=
        1499.9,
    );
    await page.evaluate(() => {
      let last = performance.now();
      const m = (window.measure = { ui: [], long: [], frames: 0, render: [] });
      const obs = new PerformanceObserver((list) =>
        m.long.push(...list.getEntries().map((e) => e.duration)),
      );
      obs.observe({ type: "longtask", buffered: false });
      const frames = new MutationObserver((records) => {
        for (const r of records)
          if (r.attributeName === "data-replay-frame-time") {
            m.frames++;
            m.render.push(Number(r.target.dataset.renderMs));
          }
      });
      frames.observe(document.querySelector("#view3d"), { attributes: true });
      function tick(now) {
        m.ui.push(now - last);
        last = now;
        if (window.measure === m) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      window.endMeasure = () => {
        obs.disconnect();
        frames.disconnect();
        window.measure = null;
        return m;
      };
    });
    await page.locator("#play").click();
    await page.waitForTimeout(5000);
    await page.locator("#play").click();
    const m = await page.evaluate(() => window.endMeasure());
    const p95 = (a) =>
      [...a].filter(Number.isFinite).sort((a, b) => a - b)[
        Math.floor((a.length - 1) * 0.95)
      ] || 0;
    assert.ok(m.frames > 3, "Rendered frames must continue advancing");
    console.log({
      backend,
      thread,
      uiFrames: m.ui.length,
      uiP95: p95(m.ui),
      longTasks: m.long.length,
      rendered: m.frames,
      renderP95: p95(m.render),
    });
  }
  assert.deepEqual(errors, []);
  await page.close();
  // Simulate older Safari/browser implementations without OffscreenCanvas
  // transfer. The app must still render the same scenes on the main thread.
  const legacy = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  await legacy.addInitScript(() =>
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      "transferControlToOffscreen",
      { value: undefined },
    ),
  );
  await open(legacy);
  assert.equal(
    await legacy.locator("#view3d").getAttribute("data-thread"),
    "main",
  );
  assert.equal(
    await legacy.locator("#view3d").getAttribute("data-backend"),
    backend,
  );
  assert.ok(
    await legacy.locator('.stat[aria-label^="HP "]').first().isVisible(),
    "Mobile observer health remains visible",
  );
  await legacy.close();
  const unsupported = await browser.newPage({
    viewport: { width: 1024, height: 768 },
  });
  await unsupported.addInitScript(() => {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      "transferControlToOffscreen",
      { value: undefined },
    );
    Object.defineProperty(navigator, "gpu", { value: undefined });
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return ["webgl", "webgl2", "webgpu", "experimental-webgl"].includes(type)
        ? null
        : get.call(this, type, ...args);
    };
  });
  await routeAssets(unsupported);
  await unsupported.goto(base);
  await unsupported.locator("#demo").setInputFiles(REPLAY_DEM);
  await unsupported
    .getByText("Stock map loaded; exact historical revision not guaranteed.")
    .waitFor({ timeout: 90000 });
  await unsupported.locator("#view3").click();
  await unsupported.waitForFunction(
    () =>
      document
        .querySelector("#status")
        .textContent.startsWith("3D unavailable"),
    null,
    { timeout: 60000 },
  );
  assert.ok(await unsupported.locator("#canvas").isVisible());
  await unsupported.locator("#seek").fill("1500");
  await unsupported.waitForFunction(() =>
    document.querySelector("#time").textContent.startsWith("23:"),
  );
  assert.ok((await unsupported.locator(".player").count()) > 0);
  await unsupported.close();
} finally {
  await browser.close();
}
