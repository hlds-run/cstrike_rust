import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const {REPLAY_URL,REPLAY_DEM,REPLAY_BSP,REPLAY_CATALOG,REPLAY_ARCHIVE,CHROMIUM,ARCHIVE_RUNTIME}=process.env;
assert(REPLAY_URL&&REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_ARCHIVE&&ARCHIVE_RUNTIME);
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const backend=process.env.BACKEND||'webgl2';
const mapName=process.env.REPLAY_MAP_NAME||'bkz_goldbhop', requireParallel=process.env.REPLAY_EXPECT_PARALLEL==='1';
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader',...(backend==='webgpu'?['--enable-unsafe-webgpu','--use-vulkan=swiftshader']:['--disable-webgpu'])]});
const archive=await fs.readFile(REPLAY_ARCHIVE),catalog=JSON.parse(await fs.readFile(REPLAY_CATALOG,'utf8'));
delete catalog.maps[mapName];
let downloads=0;
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 if(requireParallel)await page.addInitScript(()=>{
  window.mapRequestsDuringDecode=[];const original=window.fetch;
  window.fetch=function(resource,...args){
   if(String(resource).startsWith('https://gamebanana.com/dl/'))window.mapRequestsDuringDecode.push(!document.querySelector('#previewNotice')?.hidden&&!document.querySelector('#cancel')?.hidden);
   return original.call(this,resource,...args);
  };
 });
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.log(m.text());});
 const respond=(r,body,contentType='application/octet-stream')=>r.fulfill({body,contentType,headers:{'Access-Control-Allow-Origin':'*'}});
 await page.route(root+'**',async r=>r.request().url().endsWith('manifest.json')?respond(r,JSON.stringify(catalog),'application/json'):r.fulfill({status:404}));
 // Real fixture BSP/DEM and real Go archive decoder; provider metadata is mocked
 // so current third-party availability and CORS do not make regressions flaky.
 await page.route('https://gamebanana.com/apiv11/**',async r=>{
  const result=r.request().url().includes('Search/Util')||r.request().url().includes('Util/Search')?{_aRecords:[{_idRow:1,_sName:mapName,_aRootCategory:{_sName:'Maps'},_bHasFiles:true}]}:{_aFiles:[{_sFile:mapName+'.zip',_nFilesize:archive.length,_sDownloadUrl:'https://gamebanana.com/dl/1',_sAvResult:'clean'}]};
  await respond(r,JSON.stringify(result),'application/json');
 });
 await page.route('https://gamebanana.com/dl/1',async r=>{downloads++;await respond(r,archive);});
 await page.route('https://hlds-run.github.io/docs/map-archive-runtime/v2/**',async r=>{const name=r.request().url().split('/').at(-1);await respond(r,await fs.readFile(ARCHIVE_RUNTIME+'/'+name),name.endsWith('.js')?'text/javascript':'application/octet-stream');});
 await page.goto(REPLAY_URL);
 await page.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector('#view3').disabled,null,{timeout:60000});
 assert.match(await page.locator('#assetResolverStatus').textContent(),/GameBanana · BSP checksum matched/);
 if(requireParallel)assert(await page.evaluate(()=>window.mapRequestsDuringDecode.some(Boolean)),'archive request must start during progressive decode');
 await page.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:60000});
 await page.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:60000});
 assert.equal(await page.locator('#view3d').getAttribute('data-backend'),backend);
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector('#view3').disabled&&document.querySelector('#assetResolverStatus').textContent.includes('(cache)'),null,{timeout:60000});
 assert.equal(downloads,1);
 // explicit archive import follows the same CRC validation.
 await page.locator('#assetResolverArchive').setInputFiles(REPLAY_ARCHIVE);
 await page.waitForFunction(()=>document.querySelector('#assetResolverStatus').textContent.includes('Local archive · BSP checksum matched')&&!document.querySelector('#assetResolverRetry').disabled,null,{timeout:60000});
 // A deliberate retry can replace manual selection; an automatic prefetch cannot.
 await page.locator('#assetResolverRetry').evaluate(e=>e.click());
 await page.waitForFunction(()=>document.querySelector('#assetResolverStatus').textContent.includes('GameBanana (cache)')&&!document.querySelector('#assetResolverRetry').disabled,null,{timeout:60000});
 assert.equal(downloads,1);
 assert.deepEqual(errors,[]);
 console.log('PASS',backend,'real unknown map DEM, CRC match, real archive worker, automatic assets, cache and manual import');
}finally{await browser.close();}
