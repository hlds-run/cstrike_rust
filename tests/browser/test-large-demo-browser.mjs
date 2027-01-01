import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {MAX_DEM_BYTES,DEM_CHUNK_BYTES} from '../../src/browser/playback/replay-upload.js';
const {REPLAY_DEM,REPLAY_LARGE_DEM,REPLAY_OVER_DEM,REPLAY_URL}=process.env;
assert(REPLAY_DEM&&REPLAY_LARGE_DEM&&REPLAY_OVER_DEM);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
 page.on('console',e=>{if(e.type()==='error')console.log('CONSOLE',e.text())});
 await page.route('**/stock-assets/v1/**',r=>r.fulfill({status:404}));
 await page.addInitScript(()=>{
  window.__loads=[];window.__reads=[];window.__meta=null;
  const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(m,...rest){
   if(m?.kind==='load'){
    window.__loads.push({file:m.file instanceof Blob,size:m.file?.size,fullBuffer:!!m.bytes});
    this.addEventListener('message',e=>{
     if(e.data.kind==='progress'&&e.data.phase==='reading')window.__reads.push(e.data.read);
     if(e.data.kind==='loaded')window.__meta=e.data.meta;
    });
   }
   return post.call(this,m,...rest);
  };
 });
 await page.goto(REPLAY_URL||'http://127.0.0.1:8782/');
 const choose=path=>page.locator('#demo').setInputFiles(path);
 await choose(REPLAY_OVER_DEM);
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('1 GiB limit'));
 assert.deepEqual(await page.evaluate(()=>window.__loads),[]);
 const size=(await fs.stat(REPLAY_LARGE_DEM)).size;
 const smallSize=(await fs.stat(REPLAY_DEM)).size;
 assert(size>128*1024*1024&&size<=MAX_DEM_BYTES);
 await choose(REPLAY_LARGE_DEM);
 await page.waitForFunction(()=>window.__reads.some(n=>n>0),null,{timeout:60000});
 await page.locator('#cancel').click();
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Decoding cancelled'));
 await choose(REPLAY_LARGE_DEM);
 const started=Date.now();while(Date.now()-started<180000){
  const state=await page.evaluate(()=>({status:document.querySelector('#status').textContent,read:window.__reads.at(-1),meta:window.__meta,ready:!document.querySelector('#protocolToggle').disabled}));
  console.log('STATE',state.status,state.read,state.meta?.frames,state.ready);
  if(state.ready&&state.meta?.frames===28175)break;
  if(/error|unable|memory|exceeds|stopped responding|invalid|incomplete/i.test(state.status))throw Error(state.status);
  await page.waitForTimeout(1000);
 }
 await page.waitForFunction(()=>window.__meta?.frames===28175&&!document.querySelector('#protocolToggle').disabled,null,{timeout:1000});
 const result=await page.evaluate(()=>({loads:window.__loads,reads:window.__reads,meta:window.__meta}));
 assert.equal(result.loads.length,2);
 assert(result.loads.every(l=>l.file&&l.size===size&&!l.fullBuffer));
 const finalStart=result.reads.lastIndexOf(0),reads=result.reads.slice(finalStart);
 assert.equal(reads.at(-1),size);
 assert(reads.slice(1).every((n,i)=>n-reads[i]<=DEM_CHUNK_BYTES&&n>reads[i]));
 assert.equal(result.meta.map,'de_dust2');
 assert.equal(result.meta.frames,28175);
 assert.equal(result.meta.demoContainer.trailingBytesAfterTerminator,size-smallSize);
 await page.locator('#seek').evaluate(e=>{e.step='any';e.value='1500';e.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.waitForFunction(()=>document.querySelectorAll('.player').length===10,null,{timeout:60000});
 await page.evaluate(()=>{window.__meta=null;});
 await choose(REPLAY_DEM);
 await page.waitForFunction(()=>window.__meta?.frames===28175&&!document.querySelector('#protocolToggle').disabled,null,{timeout:120000});
 assert.equal((await page.evaluate(()=>window.__meta.demoContainer.trailingBytesAfterTerminator)),0);
 assert.deepEqual(errors,[]);
 console.log('PASS actual browser input, cancellation, bounded chunks, replay and replacement',size,'bytes',reads.length-1,'chunks; oversize rejected');
}finally{await browser.close();}
