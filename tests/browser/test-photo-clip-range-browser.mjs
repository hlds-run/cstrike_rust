import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const inputs={'manifest.json':process.env.REPLAY_PHOTO_MANIFEST,'maps/de_dust2.bsp':process.env.REPLAY_PHOTO_BSP,'maps/de_dust2.wad':process.env.REPLAY_PHOTO_WAD};
assert(process.env.REPLAY_URL&&process.env.REPLAY_PHOTO_DEM&&Object.values(inputs).every(Boolean));
const errors=[];
try{
 for(const mobile of [false,true]){
  const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1000,height:700},deviceScaleFactor:1,hasTouch:mobile,acceptDownloads:true});
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**',async route=>{
   const n=route.request().url().split('/stock-assets/v1/')[1];if(inputs[n])await route.fulfill({status:200,body:await readFile(inputs[n]),contentType:n.endsWith('json')?'application/json':'application/octet-stream'});else await route.fulfill({status:404});
  });
  const open=async()=>{
   await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(process.env.REPLAY_PHOTO_DEM);
   await p.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:150000});
   await p.locator('#gpuBackend').evaluate(e=>{e.value="webgl2";e.dispatchEvent(new Event('change',{bubbles:true}));});
   await p.locator('#renderThread').evaluate(e=>{e.value="worker";e.dispatchEvent(new Event('change',{bubbles:true}));});
   await p.locator('#view3').click();
   await p.waitForFunction(()=>!!document.querySelector('#view3d').dataset.cameraPose&&!document.querySelector('#photoToggle').disabled,null,{timeout:120000});
  };
  await open();
  const base=Number(await p.locator('#seek').getAttribute('min')),max=Number(await p.locator('#seek').getAttribute('max')),duration=max-base;
  const setTime=async v=>{await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=String(t);e.dispatchEvent(new Event('input',{bubbles:true}));},v);await p.waitForFunction(t=>Math.abs(Number(document.querySelector('#view3d').dataset.replayFrameTime)-t)<.02,v,{timeout:120000});};
  // Establish a separate A–B repeat selection before Photo Mode.
  await setTime(base+1);await p.keyboard.press('Shift+I');
  await setTime(base+2);await p.keyboard.press('Shift+O');
  const ab=await p.locator('#reviewLoopRange').getAttribute('style');
  assert.match(ab,/left:.*width:/);
  await setTime(base+4);
  await p.locator('#photoToggle').click();await p.locator('#photoCanvas').waitFor({state:'visible',timeout:120000});
  if(!(await p.locator('#photoSettings').isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();
  await p.locator('[data-photo-tab=gif]').click();
  await p.locator('#photoClipSetIn').click();await setTime(base+4.7);await p.locator('#photoClipSetOut').click();
  const value=async selector=>Number(await p.locator(selector).inputValue());
  const clip=async()=>[await value('#photoGifStart'),await value('#photoGifEnd')];
  assert.deepEqual(await clip(),[4,4.7]);
  const lane=p.locator('#photoClipLane'),range=p.locator('#photoGifRange'),rail=p.locator('#timelineRail');
  assert(await lane.isVisible()&&await range.isVisible());
  assert.equal(await p.locator('#reviewLoopRange').getAttribute('style'),ab);
  if(!mobile){
   // Contextual mark by pointer, not playhead. It also opens Clip from another Photo tab.
   await p.locator('[data-photo-tab=grade]').click();assert(!(await lane.isVisible()));
   const rect=await rail.boundingBox(),before=await value('#seek');
   await p.mouse.click(rect.x+rect.width*4.1/duration,rect.y+rect.height/2,{button:'right'});
   await p.locator('#timelineContextMenu [data-action="clip-in"]').click();
   assert(await lane.isVisible());
   assert(Math.abs((await clip())[0]-4.1)<duration/rect.width+.002,JSON.stringify({clip:await clip(),rect,duration}));
   assert.equal(await value('#seek'),before,'clip context does not seek');
  }
  await p.locator('#photoClipFit').click();
  await lane.scrollIntoViewIfNeeded();
  const handle=p.locator(mobile?'#photoClip-out':'#photoClip-in');
  const rect=await handle.boundingBox(),railBox=await rail.boundingBox(),delta=(mobile?.1:.1)*railBox.width/duration;
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  const before=await clip(),oldTime=await value('#seek');
  if(mobile){
   const cdp=await p.context().newCDPSession(p);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+delta*i/5,y}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else{
   await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+delta,y,{steps:5});await p.mouse.up();
  }
  const after=await clip(),edge=mobile?1:0,other=1-edge;
  assert(Math.abs(after[edge]-before[edge]-.1)<.01,JSON.stringify({before,after,delta,rect,railBox}));
  assert.equal(after[other],before[other]);assert.equal(await value('#seek'),oldTime,'edge drag does not seek');
  assert.equal(await p.locator('#reviewLoopRange').getAttribute('style'),ab);
  if(!mobile){
   await handle.focus();await p.keyboard.press('ArrowLeft');const nudged=await clip();
   assert(Math.abs(nudged[0]-after[0]+.1)<.002);assert.equal(nudged[1],after[1]);assert.equal(await value('#seek'),oldTime);
  }
  await p.screenshot({path:'/tmp/replay-clip-timeline-'+(mobile?'mobile':'desktop')+'.png'});
  // Export derives duration from exactly the range authored above.
  await p.locator('#photoClipFormat').selectOption('mp4');await p.locator('#photoClipAudio').uncheck();
  await p.locator('#photoGifFps').selectOption('10');await p.locator('#photoGifSize').selectOption('480');
  const span=(await clip())[1]-(await clip())[0],expected=Math.ceil(span*10-1e-6)/10;
  await p.locator('#photoGifPreview').click();
  await p.waitForFunction(()=>document.querySelector('#photoClipPreviewVideo').readyState>=2,null,{timeout:150000});
  assert(Math.abs(await p.locator('#photoClipPreviewVideo').evaluate(e=>e.duration)-expected)<.12);
  assert.equal(await value('#seek'),oldTime);
  await p.locator('#photoGifEnd').evaluate(e=>{e.value=String(Number(e.value)+.1);e.dispatchEvent(new Event('change',{bubbles:true}));});assert(!(await p.locator('#photoClipPreviewVideo').isVisible()),'range edits invalidate preview');
  const authored=await clip();
  await p.locator('button[aria-label="Exit photo mode"]').click();assert(!(await lane.isVisible()));assert(!(await p.locator('#photoClipTimelineTools').isVisible()));
  assert.equal(await p.locator('#reviewLoopRange').getAttribute('style'),ab);
  // Same recording keeps the clip endpoints on mode re-entry.
  await p.locator('#photoToggle').click();if(!(await p.locator('#photoSettings').isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();await p.locator('[data-photo-tab=gif]').click();
  assert.deepEqual(await clip(),authored);
  // Persisted ownership is the recording key, not another demo's absolute clock.
  const ranges=await p.evaluate(()=>JSON.parse(localStorage.getItem('cstrike.replay.photo.clip.range.v1')||'{}'));
  assert(Object.values(ranges).some(v=>Math.abs(v.start-base-authored[0])<.001&&Math.abs(v.end-base-authored[1])<.001));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow');
  console.log('PASS',mobile?'touch mobile':'mouse desktop',authored,'MP4 duration',expected);
  await p.close();
 }
 assert.deepEqual(errors,[]);
}finally{await b.close()}
