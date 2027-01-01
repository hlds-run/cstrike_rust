import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const {REPLAY_URL,REPLAY_ASSETS,REPLAY_FIXTURES,CHROMIUM,REPLAY_SCREENSHOTS='/tmp',BACKEND='webgpu'}=process.env;assert(REPLAY_URL&&REPLAY_ASSETS&&REPLAY_FIXTURES&&CHROMIUM);
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';const manifest=await fs.readFile(REPLAY_ASSETS+'/manifest.json');
async function read(p){try{return await fs.readFile(REPLAY_ASSETS+'/'+p)}catch{}if(process.env.EXTRA_ASSETS)try{return await fs.readFile(process.env.EXTRA_ASSETS+'/'+p)}catch{}return null;}
try{
 for(const row of [{file:'dust.dem',map:'de_dust2',time:114.82},{file:'nuke.dem',map:'de_nuke',time:170}]){
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?manifest:await read(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
  await page.goto(REPLAY_URL);await page.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}))},BACKEND);
  await page.locator('#demo').setInputFiles(REPLAY_FIXTURES+'/'+row.file);
  await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:240000});
  await page.locator('#seek').fill(String(row.time));await page.locator('#view3').click();
  const pose=()=>page.locator('#view3d').getAttribute('data-camera-pose').then(JSON.parse);
  const waitPose=async (fn,arg)=>page.waitForFunction(fn,arg,{timeout:120000});
  await waitPose(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.1,row.time);
  assert.deepEqual((await pose()).gazeBeams,[],'default off');
  const firstOff=await page.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-${row.map}-first-off.png`});
  await page.locator('#observerSettings > summary').click();await page.locator('#gazeBeams').check();
  await waitPose(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').gazeBeams?.length>0);
  await page.locator('#observerSettings > summary').click();
  const actual=await pose();assert(actual.gazeBeams.length<=32);assert(actual.gazeBeams.every(b=>b.slot!==actual.firstPersonPlayer));
  for (const b of actual.gazeBeams){assert(b.origin.every(Number.isFinite)&&b.end.every(Number.isFinite)&&b.direction.every(Number.isFinite));const v=b.end.map((q,i)=>q-b.origin[i]),len=Math.hypot(...v);assert(len>8&&len<=1024);assert(Math.abs(Math.hypot(...b.direction)-1)<1e-4);assert(v.every((q,i)=>Math.abs(q/len-b.direction[i])<1e-4));assert(['recordedModelPose','recordedRefdef'].includes(b.source));}
  if(row.map==='de_dust2')assert(actual.gazeBeams.some(b=>b.clippedByMap),'actual BSP clip');
  const first=await page.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-${row.map}-first.png`});
  await page.locator('#chase').click();await waitPose(()=>{const p=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return p.firstPersonPlayer===null&&p.gazeBeams?.length>0;});
  const chase=await pose();const on=await page.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-${row.map}-chase.png`});
  await page.locator('#observerSettings > summary').click();await page.locator('#gazeBeams').uncheck();await waitPose(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').gazeBeams?.length===0);
  await page.locator('#observerSettings > summary').click();const off=await page.locator('#canvas3d').screenshot({path:`${REPLAY_SCREENSHOTS}/${BACKEND}-${row.map}-off.png`});
  if(row.map==='de_dust2')assert.notDeepEqual(on,off,'chase world pixels change with rays');else assert.notDeepEqual(first,firstOff,'POV world pixels change with rays');
  assert.deepEqual(errors,[]);console.log('PASS',BACKEND,row.file,'first-person',actual.firstPersonPlayer,actual.gazeBeams.length,'chase',chase.gazeBeams.length,'clipped',chase.gazeBeams.filter(b=>b.clippedByMap).length,'teams',[...new Set(chase.gazeBeams.map(b=>b.team))], 'sources',[...new Set(chase.gazeBeams.map(b=>b.source))],"origins",[...new Set(chase.gazeBeams.map(b=>b.originSource))],"brush hull checks",chase.gazeBeams.map(b=>[b.brushHullChecks,b.opaqueBrushes]));await page.close();
 }
}finally{await browser.close()}
