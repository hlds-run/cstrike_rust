import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.REPLAY_URL||'http://127.0.0.1:8782/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route(new URL('sound-evidence-fixture.html',base).href,r=>r.fulfill({contentType:'text/html',body:`<!DOCTYPE html><html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="../../src/browser/styles/style.css"><link rel="stylesheet" href="../../src/browser/styles/fragments/replay-sound-evidence.css"><body><div id="viewer" style="width:340px"><details id="observerSettings"><summary>Settings</summary><section id="control-page-review" hidden><details id="soundGroup"><summary>Sound evidence</summary><div id="mount"></div></details></section></details></div><script type="module">
 import {createSoundEvidence} from '../../src/browser/review/replay-sound-evidence.js';
 const row={time:11,kind:'sound',serviceId:6,path:'sound/player/pl_step1.wav',channel:4,entity:2,origin:[100,200,30],pitch:100,attenuation:.8,volume:.5,flags:0,static:false};
 window.now=12;window.seeked=null;window.panel=createSoundEvidence(document.querySelector('#mount'),{getTime:()=>window.now,onSeek:t=>{window.seeked=t;window.now=t;window.panel.update(t);}});
 window.panel.setRecording([row,{...row,time:11.2,path:'sound/weapons/hegrenade-1.wav'},{...row,time:11.5,serviceId:undefined,source:'clientEvent',path:'sound/weapons/ak47-1.wav',attenuation:.4}],10);
 </script></body></html>`}));
 await page.goto(new URL('sound-evidence-fixture.html',base).href);
 await page.waitForFunction(()=>!!window.panel);
 assert.equal(await page.locator('#soundEvidenceRows button').count(),0,'do not render hidden disclosure');
 await page.locator('#observerSettings>summary').click();
 await page.$eval('#control-page-review',el=>el.hidden=false);
 await page.locator('#soundGroup>summary').click();
 await page.waitForFunction(()=>document.querySelectorAll('#soundEvidenceRows button').length===3);
 await page.locator('#soundEvidenceFilter').selectOption('weapons');
 assert.equal(await page.locator('#soundEvidenceRows button').count(),1);
 assert.match(await page.locator('#soundEvidenceRows').textContent(),/Recorded script · reconstructed sound/);
 assert.match(await page.locator('#soundEvidenceRows').textContent(),/~2,500 u cutoff/);
 await page.locator('#soundEvidenceRows button').click();assert.equal(await page.evaluate(()=>window.seeked),11.5);
 await page.locator('#soundEvidenceFilter').selectOption('steps');
 assert.match(await page.locator('#soundEvidenceRows').textContent(),/Recorded sound packet/);
 assert.match(await page.locator('#soundEvidenceRows').textContent(),/00:01\.000/);
 await page.evaluate(()=>{window.now=10.9;window.panel.update(window.now);});assert.equal(await page.locator('#soundEvidenceRows button').count(),0);
 await page.locator('#soundGroup>summary').click();await page.evaluate(()=>{window.now=12;window.panel.update(window.now);});assert.equal(await page.locator('#soundEvidenceRows button').count(),0);
 await page.locator('#soundGroup>summary').click();await page.waitForFunction(()=>document.querySelectorAll('#soundEvidenceRows button').length===1);
 await page.evaluate(()=>window.panel.reset());assert.match(await page.locator('#soundEvidenceStatus').textContent(),/No demo loaded/);
 assert.deepEqual(errors,[]);console.log('PASS browser: hidden disclosure, category filters, exact seek, rewind, close, reopen and reset');
}finally{await browser.close();}
