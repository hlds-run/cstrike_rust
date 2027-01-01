import {chromium} from "playwright";
import assert from "node:assert/strict";
import {mkdir,readFile} from "node:fs/promises";
import path from "node:path";
const env=process.env,output=env.REPLAY_TEST_OUT||"/tmp/replay-photo-tabs";
const files={"manifest.json":env.REPLAY_PHOTO_MANIFEST,"maps/de_dust2.bsp":env.REPLAY_PHOTO_BSP,"maps/de_dust2.wad":env.REPLAY_PHOTO_WAD};
assert(env.REPLAY_URL&&env.REPLAY_PHOTO_DEM&&Object.values(files).every(Boolean),"Set REPLAY_URL, REPLAY_PHOTO_DEM/BSP/WAD/MANIFEST");
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage","--enable-unsafe-swiftshader","--use-angle=swiftshader","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--disable-vulkan-surface"]});

try{
 for(const [backend,thread,mobile] of JSON.parse(env.REPLAY_PHOTO_CASES||'[["webgl2","worker",false],["webgpu","worker",false],["webgl2","main",true]]')){
  const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},deviceScaleFactor:1,hasTouch:mobile,acceptDownloads:true});
  const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",async route=>{
   const name=route.request().url().split("/stock-assets/v1/")[1],file=files[name];
   if(file)await route.fulfill({status:200,body:await readFile(file),contentType:name.endsWith("json")?"application/json":"application/octet-stream"});
   else if(name?.startsWith("sound/")&&env.REPLAY_VELOCITY_SOUNDS){try{await route.fulfill({status:200,body:await readFile(path.join(env.REPLAY_VELOCITY_SOUNDS,name)),contentType:"audio/wav"});}catch{await route.fulfill({status:404});}}else await route.fulfill({status:404});
  });
  await p.goto(env.REPLAY_URL);
  if(!mobile){
   const evidence=await p.evaluate(async()=>{
    const release=new URL(".",document.querySelector('script[type="module"]').src);const {renderClipAudio}=await import(new URL("replay-photo-audio.js",release).href),{velocityTrack}=await import(new URL("replay-photo-velocity.js",release).href);
    const velocity=[{time:0,speed:.5,ease:"smooth"},{time:.4,speed:2,ease:"hold"},{time:.7,speed:1,ease:"linear"},{time:1,speed:.5}];
    const track=velocityTrack(0,1,1,velocity),fps=30,seconds=Math.ceil(track.duration*fps)/fps;
    // Test-only PCM click; no music or arbitrary external media.
    const n=4800,bytes=new ArrayBuffer(44+n*2),view=new DataView(bytes);
    const ascii=(o,t)=>{for(let i=0;i<t.length;i++)view.setUint8(o+i,t.charCodeAt(i));};
    ascii(0,"RIFF");view.setUint32(4,bytes.byteLength-8,true);ascii(8,"WAVEfmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,48000,true);view.setUint32(28,96000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);ascii(36,"data");view.setUint32(40,n*2,true);
    for(let i=0;i<n;i++)view.setInt16(44+i*2,Math.round(15000*Math.sin(i*.22)*Math.exp(-i/900)),true);
    const sound={kind:"sound",source:"packet",path:"sound/player/pl_step1.wav",channel:1,entity:1,pitch:100,volume:1,attenuation:0,origin:[0,0,0],time:.2,endAt:.9};
    const audio={events:[sound,{...sound,time:.3,pitch:120,flags:128},{...sound,time:.55,volume:.7,flags:64}],ambientEvents:[],assetGeneration:0,profile:"enhanced",effectEnabled:()=>true,getRaw:async()=>({bytes,info:{bits:16,loop:[0,.1]}})};
    const cameras=Array.from({length:Math.ceil(seconds*fps)},()=>({origin:[0,0,0],angles:[0,0,0],positions:new Map(),slot:0}));
    const pcm=await renderClipAudio(audio,{start:0,end:1,seconds,speed:1,fps,velocity},cameras,new AbortController().signal);
    let first=-1;for(let i=0;i<pcm.pcm.length/2;i++)if(Math.abs(pcm.pcm[i*2])>.01){first=i/48000;break;}
    return {scheduled:pcm.scheduled,first,expected:track.outputAt(.2)};
   });
   assert.equal(evidence.scheduled,1);assert(Math.abs(evidence.first-evidence.expected)<.02,JSON.stringify(evidence));
  }
await p.locator("#demo").setInputFiles(env.REPLAY_PHOTO_DEM);
  await p.waitForFunction(()=>!document.querySelector("#view3").disabled,null,{timeout:150000});
  const set=async(id,value)=>p.locator(id).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}));},value);
  await set("#gpuBackend",backend);await set("#renderThread",thread);await p.locator("#view3").click();
  await p.waitForFunction(()=>!!document.querySelector("#view3d").dataset.cameraPose&&!document.querySelector("#photoToggle").disabled,null,{timeout:120000});
  const base=Number(await p.locator("#seek").getAttribute("min")),clipStart=env.REPLAY_VELOCITY_SOUNDS?118.05-base:0,clipEnd=clipStart+.6;
  async function seek(t){await p.locator("#seek").evaluate((e,t)=>{e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},base+t);await p.waitForFunction(t=>Math.abs(Number(document.querySelector("#view3d").dataset.replayFrameTime)-t)<.01,base+t,{timeout:120000});}
  await seek(clipStart);
  await p.locator("#photoToggle").click();await p.locator("#photoCanvas").waitFor({state:"visible",timeout:120000});
  if(!(await p.locator("#photoSettings").isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();
  await p.locator('[data-photo-tab=gif]').click();

  await set("#photoClipFormat","vp9");await set("#photoGifFps",10);await set("#photoGifSize",480);
  // Author the export range through the same main timeline In/Out controls
  // used by the independent repeat and velocity workflows.
  await p.locator("#photoClipSetIn").click();await seek(clipEnd);await p.locator("#photoClipSetOut").click();
  assert(Math.abs(Number(await p.locator("#photoGifStart").inputValue())-clipStart)<.002);
  assert(Math.abs(Number(await p.locator("#photoGifEnd").inputValue())-clipEnd)<.002);
  await seek(clipStart);
  await p.locator("#photoVelocity summary").click();
  await p.locator("#photoVelocityEnabled").check();
  await p.locator("#photoVelocityAdd").click();await set("#photoVelocityTime",clipStart);await set("#photoVelocitySpeed",.25);await set("#photoVelocityEase","smooth");
  await seek(clipEnd);
  await p.locator("#photoVelocityAdd").click();await set("#photoVelocityTime",clipEnd);await set("#photoVelocitySpeed",1);
  assert(await p.locator("#photoClipAudio").isEnabled());
  assert((await p.locator("#photoGifDetail").textContent()).includes("velocity ramp"));
  if(env.REPLAY_VELOCITY_SOUNDS)await p.locator("#photoClipAudio").check();else await p.locator("#photoClipAudio").uncheck();
  const expected=Number((await p.locator("#photoGifDetail").textContent()).match(/(\d+) frames/)[1]);
  assert(expected>=10&&expected<=13);
  await p.locator("#photoVelocityKey").selectOption("0");assert.equal(await p.locator("#photoVelocitySpeed").inputValue(),"0.25");
  await p.locator("#photoVelocityKey").selectOption("1");assert.equal(await p.locator("#photoVelocitySpeed").inputValue(),"1");
  await p.locator("#photoVelocityChart").scrollIntoViewIfNeeded();
  await p.screenshot({path:path.join(output,`velocity-${backend}-${thread}.png`)});
  const before=await p.locator("#seek").inputValue();
  await p.locator("#photoGifPreview").click();
  await p.waitForFunction(()=>document.querySelector("#photoClipPreviewVideo").readyState>=2,null,{timeout:150000});
  const preview=await p.locator("#photoClipPreviewVideo").evaluate(async e=>({bytes:Array.from(new Uint8Array(await(await fetch(e.src)).arrayBuffer())),duration:e.duration}));
  assert(Math.abs(preview.duration-expected/10)<.06);
  const pending=p.waitForEvent("download",{timeout:120000});await p.locator("#photoGifExport").click();const file=await pending;
  const filename=path.join(output,`velocity-${backend}-${thread}.webm`);await file.saveAs(filename);
  assert.deepEqual(await readFile(filename),Buffer.from(preview.bytes));
  assert.equal(await p.locator("#seek").inputValue(),before);
  if(env.REPLAY_VELOCITY_SOUNDS)assert(/\d+ recorded cues/.test(await p.locator("#photoGifStatus").textContent()),await p.locator("#photoGifStatus").textContent());
  const oldOut=Number(await p.locator("#photoGifEnd").inputValue());
  await p.locator("#photoClip-out").focus();await p.keyboard.press("ArrowLeft");
  assert(Math.abs(Number(await p.locator("#photoGifEnd").inputValue())-oldOut+.1)<.002);
  assert(Number((await p.locator("#photoGifDetail").textContent()).match(/(\d+) frames/)[1])<expected,"trimming Out recomputes velocity duration");
  assert(await p.locator("#photoVelocityEnabled").isChecked());
  assert.equal(await p.locator("#photoClipPreviewVideo").isVisible(),false,"trim invalidates old encoded preview");
  await p.locator("#photoVelocityEnabled").uncheck();assert(await p.locator("#photoClipAudio").isEnabled());
  assert.deepEqual(errors,[]);
  console.log("PASS speed ramp keys, smooth transition, audio guard, preview/export identical & real duration",backend,thread,mobile,expected,preview.duration);
  await p.close();
 }
}finally{await browser.close();}
