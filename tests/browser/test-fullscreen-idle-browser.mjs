import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {examples} from '../../src/browser/playback/replay-examples.js';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',url=process.env.REPLAY_URL||'http://127.0.0.1:8782/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try{
 for(const fallback of [false,true]){
  const page=await browser.newPage({viewport:fallback?{width:844,height:390}:{width:1440,height:900},hasTouch:fallback});
  page.on('pageerror',e=>errors.push(e.message));
  if(fallback)await page.addInitScript(()=>{Element.prototype.requestFullscreen=undefined;});
  await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(name==='manifest.json'?process.env.REPLAY_CATALOG:process.env.REPLAY_ASSETS+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404})});
  const paths=new Map([[examples[1].demo.url,'/tmp/replay-example-kz.dem'],[examples[1].bsp.url,'/tmp/replay-example-kz.bsp'],...examples[1].sky.map(a=>[a.url,'/tmp/replay-example-kz-skies/'+a.url.split('/').at(-1)])]);
  for(const [remote,local] of paths)await page.route(remote,async r=>r.fulfill({body:await fs.readFile(local),headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}));
  await page.goto(new URL('?example=kz-highblock&paused=1',url).href);await page.waitForFunction(()=>document.querySelector('#view3d').dataset.cameraPose,null,{timeout:100000});
  await page.locator('#fullscreen').click();await page.waitForFunction(f=>f?document.querySelector('#viewer').classList.contains('immersive'):document.fullscreenElement?.id==='viewer',fallback);
  const viewer=page.locator('#viewer'),controls=viewer.locator('.controls'),field=viewer.locator('.field');
  const box=await field.boundingBox();
  await page.mouse.move(box.width*.55,box.height*.5);await page.waitForFunction(()=>document.querySelector('#viewer').dataset.controlsIdle==='true',null,{timeout:10000});
  await page.waitForTimeout(300);assert.equal(await controls.evaluate(c=>getComputedStyle(c).opacity),'0');assert(await controls.evaluate(c=>c.inert));assert.equal(await viewer.locator('#observedPlayer').isVisible(),true);assert.deepEqual(await field.boundingBox(),box);
  await page.screenshot({path:'/tmp/replay-fullscreen-idle-'+fallback+'.png'});
  if(fallback)await page.touchscreen.tap(box.width*.5,box.height*.5);else await page.mouse.move(box.width*.57,box.height*.45);
  await page.waitForFunction(()=>document.querySelector('#viewer').dataset.controlsIdle==='false');await page.waitForTimeout(300);assert.equal(await controls.evaluate(c=>getComputedStyle(c).opacity),'1');assert(!(await controls.evaluate(c=>c.inert)));
  // Hover the desktop control bar; never lose it while scrubbing or reading settings.
  if(!fallback){await controls.hover();await page.waitForTimeout(2800);assert.equal(await viewer.getAttribute('data-controls-idle'),'false');await page.mouse.move(box.width*.4,box.height*.4);await page.waitForFunction(()=>document.querySelector('#viewer').dataset.controlsIdle==='true',null,{timeout:7000});await page.keyboard.press('Tab');await page.waitForFunction(()=>document.querySelector('#viewer').dataset.controlsIdle==='false');await page.keyboard.up('Tab');}
  else {await page.waitForFunction(()=>document.querySelector('#viewer').dataset.controlsIdle==='true',null,{timeout:7000});await page.touchscreen.tap(box.width*.5,box.height*.5);}
  await page.locator('#fullscreen').click();await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('#viewer').classList.contains('immersive'));
  assert.equal(await viewer.getAttribute('data-controls-idle'),'false');assert(!(await controls.evaluate(c=>c.inert)));
  await page.close();
 }
 assert.deepEqual(errors,[]);console.log('PASS native fullscreen and touch fallback idle fade, HUD stable, controls return, hover and keyboard accessibility');
}finally{await browser.close()}
