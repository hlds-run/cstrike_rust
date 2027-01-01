import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {chromium} from 'playwright';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const demo=process.env.REPLAY_DEM,assets=process.env.REPLAY_ASSETS,url=process.env.REPLAY_URL;assert(demo&&assets&&url);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(assets+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404})});
 await page.addInitScript(()=>{window.replayMessages=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==='load')this.addEventListener('message',e=>{const d=e.data;if(d.kind==='preview'||d.kind==='loaded')window.replayMessages.push({kind:d.kind,meta:d.meta,at:performance.now()})});return post.call(this,m,...a);};});
 await page.goto(url);assert.equal(await page.locator('#fpsLimit').inputValue(),'0');
 await page.locator('#demo').setInputFiles(demo);
 await page.waitForFunction(()=>document.querySelector('#directorAuto').getAttribute('aria-pressed')==='true'&&!document.querySelector('#directorAuto').hidden,null,{timeout:180000});
 assert(!await page.evaluate(()=>window.replayMessages.some(x=>x.kind==='loaded')),'initial director should be available during prefix decoding');
 await page.locator('#directorAuto').click();
 assert.equal(await page.locator('#directorAuto').getAttribute('aria-pressed'),'false');
 await page.waitForFunction(()=>window.replayMessages.some(x=>x.kind==='loaded')&&!document.querySelector('#protocolToggle').disabled,null,{timeout:180000});
 assert.equal(await page.locator('#directorAuto').getAttribute('aria-pressed'),'false','manual camera choice survives final decode');
 await page.locator('#directorAuto').click();
 assert.equal(await page.locator('#directorAuto').getAttribute('aria-pressed'),'true');
 const data=await page.evaluate(()=>window.replayMessages);const final=data.find(x=>x.kind==='loaded');assert.equal(final.meta.frames,284995);assert.equal(final.meta.map,'de_train');
 const preview=data.find(x=>x.kind==='preview');assert(preview&&preview.meta.frames<final.meta.frames);console.log('Actual Fastcup demo decode',data.map(x=>({kind:x.kind,frames:x.meta.frames,ms:x.at})));
 const seek=t=>page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
 async function target(t,slot){await seek(t);await page.waitForFunction(slot=>document.querySelector('#directorStatus').dataset.directorTarget===String(slot),slot,{timeout:30000});assert.equal(await page.locator('.player.selected').getAttribute('data-slot'),String(slot));}
 await target(604.1,1);await target(618.3,9);await target(709.3,12);await target(604.1,1);
 // Ordinary playback naturally crosses Fastcup's recorded director cut.
 await seek(618.0);await page.waitForFunction(()=>document.querySelector('#directorStatus').dataset.directorTarget==='1');
 await page.locator('#play').click();await page.waitForFunction(()=>document.querySelector('#directorStatus').dataset.directorTarget==='9',null,{timeout:15000});
 await page.locator('#play').click();assert.equal(await page.locator('#directorAuto').getAttribute('aria-pressed'),'true');
 await page.locator('.player[data-slot="1"]:not([disabled])').click();assert.equal(await page.locator('#directorAuto').getAttribute('aria-pressed'),'false');assert.equal(await page.locator('#directorFollow').isChecked(),false);
 await page.keyboard.press('d');await page.waitForFunction(()=>document.querySelector('#directorStatus').dataset.directorTarget==='9');
 assert.equal(await page.locator('#directorAuto').getAttribute('aria-pressed'),'true');
 await page.locator('#view3').click();await page.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#cameraInfo').textContent.includes('f a n 1 c h'),null,{timeout:90000});
 const pose=JSON.parse(await page.locator('#view3d').getAttribute('data-camera-pose'));assert(pose.origin.every(Number.isFinite));console.log('Exact recorded target has real 3D camera',pose.origin,pose.angles);
 await page.screenshot({path:'/tmp/fastcup-director-camera.png'});
 await page.setViewportSize({width:390,height:844});assert(await page.locator('#directorAuto').isVisible());assert(await page.locator('#directorAuto').evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));await page.screenshot({path:'/tmp/fastcup-director-mobile.png'});
 await page.locator('#fpsLimit').evaluate(e=>{e.value='30';e.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.reload();assert.equal(await page.locator('#fpsLimit').inputValue(),'30');
 await page.locator('#fpsLimit').evaluate(e=>{e.value='0';e.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.reload();assert.equal(await page.locator('#fpsLimit').inputValue(),'0');
 assert.deepEqual(errors,[]);console.log('PASS actual 175 MiB recording, default native director, seek and autoplay target cuts, manual override, 3D/mobile, unlimited FPS default and local persistence');
}finally{await browser.close()}
