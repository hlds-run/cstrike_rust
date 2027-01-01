import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']});
const inputs={'manifest.json':process.env.REPLAY_PHOTO_MANIFEST,'maps/de_dust2.bsp':process.env.REPLAY_PHOTO_BSP,'maps/de_dust2.wad':process.env.REPLAY_PHOTO_WAD};
assert(process.env.REPLAY_URL&&process.env.REPLAY_PHOTO_DEM&&Object.values(inputs).every(Boolean));
if(process.env.REPLAY_GIF_MODELS){for(const [path,name] of [["models/player/gsg9/gsg9.mdl","gsg9.mdl"],["models/p_knife.mdl","p_knife.mdl"],["models/v_knife.mdl","v_knife.mdl"]])inputs[path]=process.env.REPLAY_GIF_MODELS+"/"+name;}
const cases=JSON.parse(process.env.REPLAY_GIF_CASES||'[["webgl2","worker",false],["webgpu","worker",false],["webgl2","main",true]]');
const errors=[];
try{
 for(const [backend,thread,mobile] of cases){
  const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1000,height:700},deviceScaleFactor:1,hasTouch:mobile,acceptDownloads:true});
  p.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});
  await p.route('https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**',async route=>{
   const n=route.request().url().split('/stock-assets/v1/')[1];if(inputs[n])await route.fulfill({status:200,body:await readFile(inputs[n]),contentType:n.endsWith('json')?'application/json':'application/octet-stream'});else await route.fulfill({status:404});
  });
  await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(process.env.REPLAY_PHOTO_DEM);
  await p.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:150000});
  await p.locator('#gpuBackend').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
  await p.locator('#renderThread').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},thread);
  await p.locator('#view3').click();
  await p.waitForFunction(()=>!!document.querySelector('#view3d').dataset.cameraPose&&!document.querySelector('#photoToggle').disabled,null,{timeout:120000});
  const base=Number(await p.locator('#seek').getAttribute('min'));
  const setTime=async v=>{await p.locator('#seek').evaluate((e,t)=>{e.value=String(t);e.dispatchEvent(new Event('input',{bubbles:true}));},v);await p.waitForFunction(t=>Math.abs(Number(document.querySelector('#view3d').dataset.replayFrameTime)-t)<.01,v,{timeout:120000});};
  // This real POV records movement. Frame the running player from behind the
  // original eye position so the world and player move relative to one lens.
  await setTime(base+4);
  await p.locator('#photoToggle').click();await p.locator('#photoCanvas').waitFor({state:'visible',timeout:120000});
  if(mobile&&!(await p.locator("#photoSettings").isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();
  const pose=await p.locator('#view3d').evaluate(v=>JSON.parse(v.dataset.cameraPose));
  const yaw=pose.angles[1]*Math.PI/180;
  const set=async (id,v)=>p.locator(id).evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event('change',{bubbles:true}));},v);
  await set('#photo-p0',pose.origin[0]-100*Math.cos(yaw));
  await set('#photo-p1',pose.origin[1]-100*Math.sin(yaw));
  await set('#photo-p2',pose.origin[2]+10);
  await set('#photo-fov',75);
  const fixed=process.env.REPLAY_GIF_FIXED==='1';
  if(fixed){
   await set('#photo-p0',-380);await set('#photo-p1',1530);await set('#photo-p2',-3);
   await set('#photo-a0',28);await set('#photo-a1',-135);
  }
  await p.locator('[data-photo-tab=grade]').click();await p.locator('#photo-look').selectOption('Cinematic');
  await p.locator('[data-photo-tab=lens]').click();await p.locator('#photo-shape').selectOption('Star');await set('#photo-aperture',20);
  await p.waitForFunction(()=>document.querySelector('#viewer').dataset.photoSamples==='12',null,{timeout:120000});
  await p.locator('[data-photo-tab=gif]').click();await p.locator('#photoClipFormat').selectOption('gif');
  await p.locator('#photoGifStart-mark').click();
  await setTime(base+4.6);await p.locator('#photoGifEnd-mark').click();
  const size=process.env.REPLAY_GIF_SIZE||'480';await p.locator('#photoGifSize').selectOption(size);await p.locator('#photoGifFps').selectOption('10');
  await p.locator('#photoClipCameraSettings').evaluate(e=>e.open=true);await p.locator('#photoClipAdvanced').evaluate(e=>e.open=true);await p.locator('#photoGifMotion').selectOption(fixed?'fixed':'angle');
  if(!fixed){await p.locator('#photoGifBounce').evaluate(e=>{e.value='65';e.dispatchEvent(new Event('input',{bubbles:true}));});await p.locator('#photoGifAnchor').click();}
  assert(await p.locator('#photoGifRange').isVisible());
  if(mobile)await p.locator('#photoGifLoop').uncheck();
  const before=await p.locator('#seek').inputValue(),beforePose=await p.locator('#view3d').evaluate(v=>JSON.parse(v.dataset.cameraPose));
  await p.screenshot({path:'/tmp/replay-gif-'+backend+'-'+thread+'-ui.png'});
  await p.locator('#photoGifPreview').click();
  await p.waitForFunction(()=>document.querySelector('#photoGifPreviewImage').complete&&document.querySelector('#photoGifPreviewImage').naturalWidth>0,null,{timeout:150000});
  const previewBytes=await p.locator('#photoGifPreviewImage').evaluate(async e=>Array.from(new Uint8Array(await (await fetch(e.src)).arrayBuffer())));
  await p.locator('#photoGifEnlarge').click();assert(await p.locator('#photoGifExpanded').isVisible());
  await p.keyboard.press('Escape');assert(!await p.locator('#photoGifExpanded').isVisible());assert(await p.locator('#photoPanel').isVisible());
  const download=p.waitForEvent('download',{timeout:150000});await p.locator('#photoGifExport').click();
  const file=await download,path='/tmp/replay-gif-'+backend+'-'+thread+(fixed?'-fixed':'')+'.gif';await file.saveAs(path);
  const bytes=await readFile(path);assert.deepEqual(bytes,Buffer.from(previewBytes));assert.equal(bytes.subarray(0,6).toString(),'GIF89a');assert.equal(bytes[bytes.length-1],0x3b);
  assert.equal(Math.max(bytes.readUInt16LE(6),bytes.readUInt16LE(8)),Number(size));
  assert.equal(bytes.includes(Buffer.from('NETSCAPE2.0')),!mobile);
  assert.equal(await p.locator('#seek').inputValue(),before);
  await p.waitForFunction(p=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose);return c.origin.every((v,i)=>Math.abs(v-p.origin[i])<.01)&&c.projectionFov===p.projectionFov},beforePose,{timeout:120000});
  assert.equal(await p.locator('#photo-look').inputValue(),'Cinematic');assert.equal(await p.locator('#photo-shape').inputValue(),'Star');
  await p.locator('#photoGifStatus').waitFor({state:'visible'});assert((await p.locator('#photoGifStatus').textContent()).includes('6 frames'));
  if(!mobile){
   // Cancel an active longer export, verify no second download and usable controls.
   await set('#photoGifEnd',6);assert(!await p.locator('#photoGifPreviewImage').isVisible());
   let count=0;p.on('download',()=>count++);
   await p.locator('#photoExport').click();await p.locator('#photoGifCancel').waitFor({state:'visible'});
   await p.locator('#photoGifCancel').click();await p.waitForFunction(()=>document.querySelector('#photoGifCancel').hidden,null,{timeout:120000});
   assert.equal(count,0);assert.equal(await p.locator('#seek').inputValue(),before);assert(await p.locator('#photoGifExport').isEnabled());
  }
  await p.locator('button[aria-label="Exit photo mode"]').click();assert(!await p.locator('#photoGifRange').isVisible());
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow');
  console.log('PASS',backend,thread,mobile,path,bytes.length);await p.close();
 }
 assert.deepEqual(errors,[]);
}finally{await b.close()}
