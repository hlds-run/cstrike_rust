import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
// The caller creates a short local fixture with tools/diagnostics/trim-hldemo.mjs.
// No DEM or custom map is rehosted. Keep this browser test short; the full
// original match is reserved for occasional engine-level regression.
const {CHROMIUM,REPLAY_URL,REPLAY_HL_DEM,REPLAY_HL_BSP,REPLAY_HL_WAD,REPLAY_HL_MANIFEST,REPLAY_ASSETS}=process.env;
assert(CHROMIUM&&REPLAY_URL&&REPLAY_HL_DEM&&REPLAY_HL_BSP&&REPLAY_HL_WAD&&REPLAY_HL_MANIFEST&&REPLAY_ASSETS);
const stock="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-webgpu"]});
try{
  const p=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.route(stock+"**",async route=>{
    const key=route.request().url().slice(stock.length);
    const file=key==="manifest.json"?REPLAY_HL_MANIFEST:/^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key)?path.join(REPLAY_ASSETS,key):null;
    const body=file?await readFile(file).catch(()=>null):null;
    await route.fulfill(body?{body,contentType:key==="manifest.json"?"application/json":"application/octet-stream",headers:{"Access-Control-Allow-Origin":"*"}}:{status:404});
  });
  await p.goto(REPLAY_URL);
  await p.locator("#demo").setInputFiles(REPLAY_HL_DEM);
  await p.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:60000});
  assert.equal(await p.locator("#viewer").getAttribute("data-generic-game"),"true");
  await p.locator("#bsp").setInputFiles(REPLAY_HL_BSP);
  await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:60000});
  await p.locator("#wad").setInputFiles(REPLAY_HL_WAD);
  await p.waitForTimeout(300);
  await p.locator("#seek").evaluate(e=>{e.step="any";e.value="60";e.dispatchEvent(new Event("input",{bubbles:true}));});
  await p.locator(".player[data-slot='4']:not([disabled])").click();
  await p.locator("#gpuBackend").evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event("change",{bubbles:true}));});
  await p.locator("#view3").click();
  await p.waitForFunction(()=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-60)<.1,null,{timeout:60000});
  assert.match(await p.locator("#observedName").textContent(),/TrUeBlOoD/);
  await p.locator("#scoreboardToggle").click();
  assert.match(await p.locator("#scoreboardColumns").textContent(),/Held model/);
  assert(!((await p.locator("#scoreboardColumns").textContent()).includes("Money")));
  assert.deepEqual(errors,[]);
  console.log("PASS short local Half-Life HLTV prefix: neutral roster, matching BSP/WAD, 3D selection and scoreboard");
}finally{await browser.close();}
