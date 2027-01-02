import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const {REPLAY_URL,CHROMIUM,ARCHIVE_RUNTIME,REPLAY_CATALOG,REPLAY_BSP,REPLAY_DEM,REPLAY_MULTI_ZIP,REPLAY_GZIP,REPLAY_SHRUB_ZIP,REPLAY_SHRUB_MAP}=process.env;
for(const x of [REPLAY_URL,CHROMIUM,ARCHIVE_RUNTIME,REPLAY_CATALOG,REPLAY_BSP,REPLAY_DEM,REPLAY_MULTI_ZIP,REPLAY_GZIP,REPLAY_SHRUB_ZIP,REPLAY_SHRUB_MAP])assert(x);
const backend=process.env.BACKEND||'webgl2',stock='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader',...(backend==='webgpu'?['--enable-unsafe-webgpu','--use-vulkan=swiftshader']:['--disable-webgpu'])]});
try{
 const page=await browser.newPage({viewport:{width:backend==='webgpu'?1280:390,height:backend==='webgpu'?800:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
   window.testLoads=[];window.testStates=[];window.testMeta=[];
   const post=Worker.prototype.postMessage;
   Worker.prototype.postMessage=function(m,...args){if(m.kind==='load'){window.testLoads.push(m.file?.name);this.addEventListener('message',e=>{if(e.data.kind==='loaded'||e.data.kind==='preview')window.testMeta.push({time:e.data.initialViewTime,meta:e.data.meta});});}return post.call(this,m,...args);};
   document.addEventListener('DOMContentLoaded',()=>{const el=document.querySelector('#loadingStages');new MutationObserver(()=>{window.testStates.push(el.innerText);}).observe(el,{subtree:true,attributes:true,childList:true,characterData:true});});
 });
 const catalog=JSON.parse(await fs.readFile(REPLAY_CATALOG,'utf8'));delete catalog.maps.bkz_goldbhop;delete catalog.maps.kz_shrubhop_h;
 const reply=(r,body,contentType='application/octet-stream')=>r.fulfill({body,contentType,headers:{'Access-Control-Allow-Origin':'*','Content-Length':String(Buffer.byteLength(body))}});
 await page.route(stock+'**',async r=>r.request().url().endsWith('manifest.json')?reply(r,JSON.stringify(catalog),'application/json'):r.fulfill({status:404}));
 let delay=false,sourceDownloads=0,pinnedDownloads=0;
 await page.route('https://hlds-run.github.io/docs/map-archive-runtime/**',async r=>{
   if(delay&&r.request().url().includes('/v2/'))await new Promise(r=>setTimeout(r,1200));
   const [version,name]=r.request().url().split('/').slice(-2);await reply(r,await fs.readFile(ARCHIVE_RUNTIME+'/'+version+'/'+name),name.endsWith('.js')?'text/javascript':'application/octet-stream');
 });
 await page.route('https://hlds-run.github.io/replay-lab/map-packages/kz_shrubhop_h.zip',async r=>{pinnedDownloads++;await reply(r,await fs.readFile(REPLAY_SHRUB_MAP));});
 await page.route('https://gamebanana.com/apiv11/**',async r=>{sourceDownloads++;await reply(r,JSON.stringify({_aRecords:[]}), 'application/json');});
 await page.route('https://api.github.com/repos/TheBestPlan/**',async r=>r.fulfill({status:403}));
 await page.route('https://media.githubusercontent.com/media/TheBestPlan/**',async r=>r.fulfill({status:404}));
 await page.route('https://raw.githubusercontent.com/TheBestPlan/**',async r=>r.fulfill({status:404}));
 await page.route('https://ia601000.us.archive.org/view_archive.php?**',async r=>{await new Promise(r=>setTimeout(r,600));await reply(r,await fs.readFile(REPLAY_BSP));});
 await page.goto(REPLAY_URL);
 await page.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 const ready=async map=>{await page.waitForFunction(m=>document.querySelector('#mapname').textContent===m&&!!document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,map,{timeout:90000});};
 // Exact public bytes of the user's own WR ZIP; pinned map ZIP is also real.
 await page.locator('#demo').setInputFiles(REPLAY_SHRUB_ZIP);
 await ready('kz_shrubhop_h');
 assert.equal(await page.locator('#view3d').getAttribute('data-backend'),backend);
 assert.match(await page.locator('#assetResolverStatus').textContent(),/KZ-Rush.*BSP checksum matched/);
 assert.equal(pinnedDownloads,1);
 const first=await page.evaluate(()=>({time:Number(document.querySelector('#view3d').dataset.replayFrameTime),meta:window.testMeta.at(-1),states:window.testStates}));
 assert(first.time>first.meta.meta.playbackStart,'first view is after recorded playback start');
 assert(Math.abs(first.time-first.meta.time)<.1,'first render uses exact initial stored sample');
 assert(first.states.some(s=>/Reading archive|Scanning archive|Extracting archive/.test(s)));
 assert(first.states.some(s=>/Downloading verified kz_shrubhop_h package/.test(s)));
 assert(first.states.some(s=>/Preparing 3D renderer|Rendering first view/.test(s)));
 if(backend==='webgpu'){assert.deepEqual(errors,[]);console.log('PASS',backend,'actual user WR ZIP and verified KZ-Rush package, exact initial frame and progress');}else{
 // Two DEMs plus their matching BSP: select a member and don't fetch a map.
 const previous=await page.evaluate(()=>window.testLoads.length);
 await page.locator('#demo').setInputFiles(REPLAY_MULTI_ZIP);
 await page.locator('#archiveDemoDialog').waitFor({state:'visible',timeout:60000});
 assert.equal(await page.locator('#archiveDemoList option').count(),2);
 assert.equal(await page.evaluate(()=>window.testLoads.length),previous);
 await page.locator('#archiveDemoList').selectOption('1');await page.locator('#archiveDemoOpen').click();
 await ready('bkz_goldbhop');
 assert.match(await page.locator('#assetResolverStatus').textContent(),/Demo archive.*BSP checksum matched/);
 assert.equal(sourceDownloads,0,'bundled map avoids provider lookup');
 assert.equal(await page.evaluate(()=>window.testLoads.at(-1)),'second.dem');
 // Drop an actual standalone compressed DEM; seek while assets are pending.
 const gzip=await fs.readFile(REPLAY_GZIP);await page.evaluate(data=>{
   const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0)),dt=new DataTransfer();
   dt.items.add(new File([bytes],'run.dem.gz'));document.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
 },gzip.toString('base64'));
 await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='bkz_goldbhop'&&!document.querySelector('#seek').disabled&&document.querySelector('#view3').disabled,null,{timeout:60000});
 const target=await page.locator('#seek').evaluate(e=>{e.value=String(Number(e.min)+3);e.dispatchEvent(new Event('input',{bubbles:true}));return Number(e.value);});
 await ready('bkz_goldbhop');
 assert(Math.abs(Number(await page.locator('#view3d').getAttribute('data-replay-frame-time'))-target)<.1,'asset readiness cannot reset manual seek');
 // A cancelled archive never starts consuming a DEM.
 delay=true;await page.locator('#demo').setInputFiles(REPLAY_MULTI_ZIP);
 await page.locator('#cancel').waitFor({state:'visible'});await page.locator('#cancel').click();
 await page.waitForTimeout(1400);assert(await page.locator('#archiveDemoDialog').isHidden());assert(await page.locator('#cancel').isHidden());
 assert.deepEqual(errors,[]);
 console.log('PASS',backend,'actual user WR ZIP, matching bundled BSP, multiple members, gzip drag/drop, seek preservation, cancellation and mobile layout');
}}finally{await browser.close();}
