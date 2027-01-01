import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--disable-vulkan-surface']});
const inputs={'manifest.json':process.env.REPLAY_PHOTO_MANIFEST,'maps/de_dust2.bsp':process.env.REPLAY_PHOTO_BSP,'maps/de_dust2.wad':process.env.REPLAY_PHOTO_WAD};
assert(process.env.REPLAY_URL&&process.env.REPLAY_PHOTO_DEM&&Object.values(inputs).every(Boolean),'Set REPLAY_URL, REPLAY_PHOTO_DEM/BSP/WAD/MANIFEST');
let errors=[];
try{
 for(const [backend,thread,mobile] of JSON.parse(process.env.REPLAY_PHOTO_CASES||'[["webgl2","worker",false],["webgpu","worker",false],["webgl2","main",true]]')){
  const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1000,height:700},deviceScaleFactor:1,hasTouch:mobile,acceptDownloads:true});
  p.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});
  await p.route('https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**',async route=>{
   const n=route.request().url().split('/stock-assets/v1/')[1];if(inputs[n])await route.fulfill({status:200,body:await readFile(inputs[n]),contentType:n.endsWith('json')?'application/json':'application/octet-stream'});else await route.fulfill({status:404});
  });
  await p.goto(process.env.REPLAY_URL);
  await p.locator('#demo').setInputFiles(process.env.REPLAY_PHOTO_DEM);
  await p.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:150000});
  await p.locator('#gpuBackend').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
  await p.locator('#renderThread').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},thread);
  await p.locator('#view3').click();
  await p.waitForFunction(()=>{const v=document.querySelector('#view3d');return !!v.dataset.cameraPose&&!document.querySelector('#photoToggle').disabled},null,{timeout:120000});
  console.log('ready',backend,thread,await p.locator('#view3d').evaluate(v=>({backend:v.dataset.backend,thread:v.dataset.thread,camera:JSON.parse(v.dataset.cameraPose).origin})));
  const replayTime=await p.locator('#seek').inputValue(),camBefore=await p.locator('#view3d').evaluate(v=>JSON.parse(v.dataset.cameraPose));
  await p.locator('#photoToggle').click();
  await p.locator('#photoCanvas').waitFor({state:'visible',timeout:120000});
  const hash=()=>p.locator('#photoCanvas').evaluate(async c=>{const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let nz=0;for(let i=0;i<data.length;i+=4)if(data[i]+data[i+1]+data[i+2]>0)nz++;const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));return {hash:[...bytes].map(b=>b.toString(16).padStart(2,'0')).join(''),nz,width:c.width,height:c.height};});
  const before=await hash();assert(before.nz>before.width*before.height*.1,JSON.stringify(before));assert.equal(await p.locator('#seek').inputValue(),replayTime);
  if(mobile&&!(await p.locator("#photoSettings").isVisible()))await p.locator('#photoPanel button[aria-controls="photoSettings"]').click();
  assert(await p.locator('#photoSettings').isVisible());
  await p.locator('#photo-fov').evaluate(e=>{e.value='65';e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose).projectionFov===65,null,{timeout:120000});
  assert.notEqual((await hash()).hash,before.hash);
  await p.locator('#photo-a2').evaluate(e=>{e.value='7';e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.locator('#photo-p0').evaluate(e=>{e.value=String(Number(e.value)+8);e.dispatchEvent(new Event('change',{bubbles:true}));});
  const retainedX=await p.locator('#photo-p0').inputValue();
  await p.locator('[data-photo-tab=lens]').click();await p.locator('#photo-focus').evaluate(e=>{e.value='96';e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.locator('#photo-aperture').evaluate(e=>{e.value='65';e.dispatchEvent(new Event('change',{bubbles:true}));});
  if(!mobile){await p.locator('button[aria-label="Exit photo mode"]').evaluate(e=>e.blur());await p.locator('#canvas3d').focus();await p.keyboard.press('m');assert(await p.locator('#photoGrid').isVisible());await p.keyboard.press('m');}
  await p.locator('#photo-shape').selectOption('Star');await p.waitForFunction(()=>document.querySelector('#viewer').dataset.photoSamples==='12'&&document.querySelector('.photo-status').textContent.includes('aperture'),null,{timeout:120000});
  const star=await hash();assert(star.nz>star.width*star.height*.1);
  await p.locator('#photo-shape').selectOption('Heart');await p.waitForTimeout(100);
  await p.waitForFunction(async prev=>{const c=document.querySelector('#photoCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',d))].map(x=>x.toString(16).padStart(2,'0')).join('');return h!==prev;},star.hash,{timeout:120000});
  const heart=await hash();assert.notEqual(heart.hash,star.hash);
  await p.locator('#photo-chromatic').evaluate(e=>{e.value='80';e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.waitForFunction(async prev=>{const c=document.querySelector('#photoCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return [...new Uint8Array(await crypto.subtle.digest('SHA-256',d))].map(x=>x.toString(16).padStart(2,'0')).join('')!==prev;},heart.hash,{timeout:120000});
  await p.locator('[data-photo-tab=grade]').click();await p.locator('button[title="Toggle all optics · V"]').click();
  await p.waitForFunction(()=>document.querySelector('#viewer').dataset.photoSamples==='1',null,{timeout:120000});
  if(mobile){await p.locator('button[title="Toggle all optics · V"]').click();await p.waitForFunction(()=>document.querySelector('#viewer').dataset.photoSamples==='12',null,{timeout:120000});await p.locator('#photoResolution').selectOption('2');}
  const download=p.waitForEvent('download',{timeout:120000});
  await p.locator('#photoExport').click();const file=await download;await file.saveAs('/tmp/replay-photo-'+backend+'-'+thread+'.png');
  const bytes=await readFile('/tmp/replay-photo-'+backend+'-'+thread+'.png');if(mobile){assert.equal(bytes.readUInt32BE(16),before.width*2);assert.equal(bytes.readUInt32BE(20),before.height*2);assert.equal(await p.locator('#viewer').getAttribute('data-photo-samples'),'48');}assert.equal(bytes.subarray(1,4).toString(),'PNG');assert(bytes.length>1000);
  await p.screenshot({path:'/tmp/replay-photo-'+backend+'-'+thread+'-ui.png'});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow');
  await p.locator('button[aria-label="Exit photo mode"]').click();await p.waitForFunction(()=>!document.querySelector('#viewer').dataset.photoMode);
  assert.equal(await p.locator('#seek').inputValue(),replayTime);
  await p.waitForFunction(before=>{const c=JSON.parse(document.querySelector('#view3d').dataset.cameraPose);return c.origin.every((v,i)=>Math.abs(v-before.origin[i])<.001)&&c.projectionFov===before.projectionFov},camBefore,{timeout:120000});
  // Reopen after scrubbing the main timeline: restore camera and the entire
  // grade/lens state independently of the observer camera.
  await p.locator('#seek').evaluate(e=>{e.value=String(Number(e.value)+1);e.dispatchEvent(new Event('input',{bubbles:true}));});
  await p.waitForTimeout(300);
  await p.locator('#photoToggle').click();
  await p.locator('#photoCanvas').waitFor({state:'visible',timeout:120000});
  assert.equal(await p.locator('#photo-fov').inputValue(),'65');
  assert.equal(await p.locator('#photo-a2').inputValue(),'7');
  assert.equal(await p.locator('#photo-p0').inputValue(),retainedX);
  assert.equal(await p.locator('#photo-shape').inputValue(),'Heart');
  assert.equal(await p.locator('#photo-chromatic').inputValue(),'80');
  assert.equal(await p.locator('#photo-focus').inputValue(),'96');
  assert.equal(await p.locator('#photo-aperture').inputValue(),'65');
  assert.equal(await p.locator('#photoResolution').inputValue(),mobile?'2':'1');
  await p.locator('[data-photo-tab=grade]').click();
  const old=await hash();
  await p.locator('#photo-look').selectOption('Golden');
  await p.locator('#photo-look-intensity').evaluate(e=>{e.value='50';e.dispatchEvent(new Event('change',{bubbles:true}));});
  await p.waitForFunction(async prev=>{const c=document.querySelector('#photoCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return [...new Uint8Array(await crypto.subtle.digest('SHA-256',d))].map(x=>x.toString(16).padStart(2,'0')).join('')!==prev;},old.hash,{timeout:120000});
  assert.equal(await p.locator('#photo-warmth').inputValue(),'12.5');
  assert.equal(await p.locator('#photo-contrast').inputValue(),'104');
  assert.equal(await p.locator('#photo-shape').inputValue(),'Heart');
  await p.locator('button[aria-label="Exit photo mode"]').click();
  const stored=await p.evaluate(()=>JSON.parse(localStorage.getItem('cstrike.replay.photo.v1')));
  assert.equal(stored.look,'Golden');assert.equal(stored.intensity,50);assert.equal(stored.optics.warmth,12.5);assert.equal(stored.optics.shape,'Heart');assert.equal(stored.fov,65);
  await p.locator('#photoToggle').click();
  await p.locator('#photoCanvas').waitFor({state:'visible',timeout:120000});
  assert.equal(await p.locator('#photo-look').inputValue(),'Golden');
  assert.equal(await p.locator('#photo-look-intensity').inputValue(),'50');
  assert.equal(await p.locator('#photo-warmth').inputValue(),'12.5');
  await p.locator('button[aria-label="Exit photo mode"]').click();
  if(backend==="webgl2"&&thread==="worker"){
   await p.reload();
   await p.locator('#demo').setInputFiles(process.env.REPLAY_PHOTO_DEM);
   await p.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:150000});
   await p.locator('#view3').click();
   await p.waitForFunction(()=>!!document.querySelector('#view3d').dataset.cameraPose&&!document.querySelector('#photoToggle').disabled,null,{timeout:120000});
   await p.locator('#photoToggle').click();
   await p.locator('#photoCanvas').waitFor({state:'visible',timeout:120000});
   assert.equal(await p.locator('#photo-look').inputValue(),'Golden');
   assert.equal(await p.locator('#photo-look-intensity').inputValue(),'50');
   assert.equal(await p.locator('#photo-shape').inputValue(),'Heart');
   assert.equal(await p.locator('#photo-fov').inputValue(),'65');
   await p.locator('#photo-warmth').evaluate(e=>{e.value='40';e.dispatchEvent(new Event('change',{bubbles:true}));});
   assert.equal(await p.locator('#photo-look').inputValue(),'Custom');
   assert(!await p.locator('#photo-look-intensity').isVisible());
   await p.locator('button[aria-label="Exit photo mode"]').click();
  }
  console.log('PASS',backend,thread,mobile,{before,star:star.hash,heart:heart.hash,PNG:bytes.length});
  await p.close();
 }
 assert.deepEqual(errors,[]);
}finally{await b.close()}
