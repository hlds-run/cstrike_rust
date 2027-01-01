import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const url=process.env.REPLAY_URL||'http://127.0.0.1:8782/',browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';const demo=process.env.REPLAY_DEM||'/tmp/replay-test.dem';
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>{errors.push(e.message);console.log('Error',e.message)});
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(name==='manifest.json'?process.env.REPLAY_CATALOG:process.env.REPLAY_ASSETS+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404})});
 // Record actual worker message order. The slow fixture delays only the
 // cooperative yields to give a deterministic user interaction window.
 await page.addInitScript(()=>{window.replayMessages=[];window.loadedAt=0;const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==='load')this.addEventListener('message',e=>{const d=e.data;if(d.kind==='preview'||d.kind==='loaded'||d.kind==='frame')window.replayMessages.push({kind:d.kind,t:d.frame?.time,end:d.meta?.end,frames:d.meta?.frames,at:performance.now()});});return post.call(this,m,...a);};});
 await page.route('**/worker.js',async route=>{
  const response=await route.fetch(),body=await response.text();
  // Same actual decoder, different throughput to simulate a slower machine.
  await route.fulfill({response,body:body.replace('await new Promise(r=>setTimeout(r,0));','await new Promise(r=>setTimeout(r,previewSent?180:0));')});
 });
 await page.goto(url);await page.locator('#demo').setInputFiles(demo);
 await page.waitForFunction(()=>window.replayMessages.some(m=>m.kind==='preview')&&document.querySelector('#previewNotice').hidden===false&&!document.querySelector('#play').disabled,null,{timeout:60000});
 const first=await page.evaluate(()=>window.replayMessages.find(m=>m.kind==='preview'));
 const previousEnd=Number(await page.locator('#seek').getAttribute('max'));assert.equal(previousEnd,first.end);assert(first.frames<28175);
 assert.equal(await page.locator('#protocolToggle').isDisabled(),true);
 assert(await page.locator('#cancel').isVisible());
 await page.locator('#play').click();await page.waitForFunction(()=>window.replayMessages.some(m=>m.kind==='frame')&&!window.replayMessages.some(m=>m.kind==='loaded'),null,{timeout:5000});
 const before=Number(await page.locator('#seek').inputValue());
 const start=Number(await page.locator('#seek').getAttribute('min'));
 await page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},start+10);
 await page.waitForFunction(t=>window.replayMessages.some(m=>m.kind==='frame'&&Math.abs(m.t-t)<1),start+10);
 await page.locator('#play').click();
 await page.locator('#view3').click();await page.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose&&!window.replayMessages.some(m=>m.kind==='loaded'),null,{timeout:10000});
 await page.screenshot({path:'/tmp/replay-progressive-preview-3d.png'});
 // Seek into the last buffered second and demand a larger playable prefix.
 await page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},previousEnd-1);
 await page.waitForFunction(end=>window.replayMessages.filter(m=>m.kind==='preview').length>1&&Number(document.querySelector('#seek').max)>end&&!window.replayMessages.some(m=>m.kind==='loaded'),previousEnd,{timeout:15000});
 const chosen=Number(await page.locator('#seek').inputValue());
 await page.screenshot({path:'/tmp/replay-progressive-preview.png'});
 await page.waitForFunction(()=>window.replayMessages.some(m=>m.kind==='loaded')&&!document.querySelector('#protocolToggle').disabled,null,{timeout:60000});
 assert((Number(await page.locator('#seek').getAttribute('max')))>previousEnd);assert(await page.locator('#previewNotice').isHidden());assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play');
 assert(Math.abs(Number(await page.locator('#seek').inputValue())-chosen)<.2,'final load must preserve paused seek position');
 const stats=await page.evaluate(()=>{const p=window.replayMessages.find(m=>m.kind==='preview'),f=window.replayMessages.find(m=>m.kind==='frame'),l=window.replayMessages.find(m=>m.kind==='loaded');return {preview:p,frame:f,loaded:l}});assert(stats.frame.at<stats.loaded.at);
 console.log('PASS real early 2D and 3D frames, demand extension and controls before complete decode',stats,'seek preserved',chosen);
 // Open again, cancel while a partial recording is playing and make sure no
 // stale partial worker result reaches the replacement generation.
 await page.evaluate(()=>window.replayMessages=[]);await page.locator('#demo').setInputFiles(demo);
 await page.waitForFunction(()=>window.replayMessages.some(m=>m.kind==='preview')&&!document.querySelector('#previewNotice').hidden,null,{timeout:60000});await page.locator('#cancel').click();
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Decoding cancelled'));
 assert(await page.locator('#previewNotice').isHidden());assert(await page.locator('#play').isDisabled());
 await page.locator('#demo').setInputFiles('/tmp/replay-example-kz.dem');
 await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='kz_ea_highblock'&&!document.querySelector('#protocolToggle').disabled,null,{timeout:60000});
 assert.equal(await page.locator('#time').textContent(),'00:00 / 02:52');assert.deepEqual(errors,[]);
 console.log('PASS cancel preview and replace by a real POV recording');
}finally{await browser.close()}
