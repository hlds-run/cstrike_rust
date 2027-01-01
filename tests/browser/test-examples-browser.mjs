import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {examples} from '../../src/browser/playback/replay-examples.js';
const {REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS,REPLAY_URL}=process.env;assert(REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
const gl=process.env.BACKEND==='webgl2',url=REPLAY_URL||'http://127.0.0.1:8781/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>console.log('FAILED',r.url(),r.failure()?.errorText));
 await page.route(root+'**',async r=>{
  const name=r.request().url().slice(root.length),file=name==='manifest.json'?REPLAY_CATALOG:name==='maps/de_dust2.bsp'?REPLAY_BSP:name==='maps/de_dust2.wad'?REPLAY_WAD:REPLAY_ASSETS+'/'+name;
  const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});
 });
 // Use original public URLs by default. Local fixture mode is for deterministic
 // offline regression; it serves the SHA-verified bytes of those same URLs.
 if(process.env.EXAMPLE_OFFLINE==='1'){
  const paths=new Map([[examples[0].demo.url,'/tmp/replay-example-dust2.dem'],[examples[1].demo.url,'/tmp/replay-example-kz.dem'],[examples[1].bsp.url,'/tmp/replay-example-kz.bsp'],...examples[1].sky.map(a=>[a.url,'/tmp/replay-example-kz-skies/'+a.url.split('/').at(-1)])]);
  for(const [remote,local] of paths)await page.route(remote,async r=>r.fulfill({body:await fs.readFile(local),headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}));
 }
 const got=[];page.on('response',r=>{if(examples.some(e=>e.demo.url===r.url()||e.bsp?.url===r.url()||e.sky?.some(a=>a.url===r.url())))got.push([r.url(),r.status()]);});
 await page.goto(url);assert.equal(await page.locator('.example-open').count(),examples.length);
 await page.locator('[data-example="navi-fx-dust2"]').click();
 await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='de_dust2'&&document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:100000});
 await page.waitForFunction(()=>+document.querySelector('#view3d').dataset.replayFrameTime>114.5,null,{timeout:30000});
 const first=+await page.locator('#view3d').getAttribute('data-replay-frame-time');await page.waitForTimeout(500);assert(+await page.locator('#view3d').getAttribute('data-replay-frame-time')>first);
 await page.keyboard.press('Space');await page.waitForTimeout(300);
 assert(page.url().includes('example=navi-fx-dust2'));assert.equal(await page.locator('#view3d').getAttribute('data-backend'),gl?'webgl2':'webgpu');
 await page.screenshot({path:'/tmp/replay-example-dust2-'+(gl?'gl':'gpu')+'.png'});
 // A true shared deep link loads a different recording on a mobile viewport.
 await page.setViewportSize({width:390,height:844});await page.goto(new URL('?example=kz-highblock',url).href);
 await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='kz_ea_highblock'&&document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:100000});
 await page.waitForFunction(()=>+document.querySelector('#view3d').dataset.replayFrameTime>688.0&&JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').recorded===true,null,{timeout:30000});
 assert((await page.locator('#status').textContent()).includes('CRC matches'));
 assert(page.url().includes('example=kz-highblock'));
 await page.screenshot({path:'/tmp/replay-example-kz-'+(gl?'gl':'gpu')+'.png'});
 const view=JSON.parse(await page.locator('#view3d').getAttribute('data-camera-pose'));assert(view.origin.every(Number.isFinite));const before=+await page.locator("#view3d").getAttribute("data-replay-frame-time");await page.waitForTimeout(600);const next=JSON.parse(await page.locator("#view3d").getAttribute("data-camera-pose"));assert(+await page.locator("#view3d").getAttribute("data-replay-frame-time")>before);assert.notDeepEqual(next.origin,view.origin,"POV example camera should move during playback");
 assert(await page.locator('#examplesList').evaluate(e=>e.scrollWidth<=e.clientWidth));
 assert(got.some(([u,s])=>u===examples[0].demo.url&&s===200)&&got.some(([u,s])=>u===examples[1].demo.url&&s===200)&&got.some(([u,s])=>u===examples[1].bsp.url&&s===200));
 assert.equal(got.filter(([u,s])=>examples[1].sky.some(a=>a.url===u)&&s===200).length,6);
 console.log('PASS',gl?'gl':'gpu','two actual public examples, autoplay, correct map, shared link, mobile fit, six matching sky faces',got.length);
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
