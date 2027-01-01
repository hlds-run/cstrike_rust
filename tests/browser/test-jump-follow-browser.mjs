import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**',r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);
 await page.locator('#demo').setInputFiles(process.env.REPLAY_GOLDBHOP);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:120000});
 const seek=t=>page.locator('#seek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
 const time=async()=>+await page.locator('#seek').inputValue();
 await seek(2289.5);await page.locator('#profile-review').click();
 await page.locator('#observerSettings>summary').click();await page.locator('#control-tab-review').click();
 const group=page.locator('details[data-review-group=jumps]');if(!await group.evaluate(e=>e.open))await group.locator('summary').click();
 await page.locator('#jumpInspectorOpen').click();const detail=page.locator('#jumpInspector'),graph=page.locator('#jumpGraph');await graph.waitFor();
 const selected=async()=>+await detail.getAttribute('data-jump-start');
 const waitJump=t=>page.waitForFunction(t=>{const e=document.querySelector('#jumpInspector');return +e.dataset.jumpStart<=t&&t<=+e.dataset.jumpEnd},t);
 await waitJump(2289.5);assert.equal(await page.locator('#jumpFrameSlider').count(),0);
 const start=await selected();
 const pt=async(x,y)=>graph.evaluate((g,[x,y])=>{const p=new DOMPoint(x,y).matrixTransform(g.getScreenCTM());return {x:p.x,y:p.y}},[x,y]);
 await graph.scrollIntoViewIfNeeded();const a=await pt(100,60),b=await pt(610,60),before=await time();
 await page.mouse.move(a.x,a.y);const hover=await detail.locator('.jump-sample').textContent();assert.match(hover,/^-\d+ ms · .* u\/s · Δ /);assert.equal(await time(),before);
 await page.mouse.down();const first=await time();assert(first<before);await page.mouse.move(b.x,b.y,{steps:10});await page.mouse.up();assert(await time()>first+.8);assert.equal(await selected(),start);
 await graph.focus();await page.keyboard.press('Home');const home=await time();await page.keyboard.press('Period');await page.waitForFunction(t=>+document.querySelector('#seek').value>t,home);await page.keyboard.press('Comma');await page.waitForFunction(t=>Math.abs(+document.querySelector('#seek').value-t)<.03,home);
 await page.locator('#jumpLoop').click();await page.waitForFunction(t=>Math.abs(+document.querySelector('#seek').value-t)<.03,home);assert.equal(await selected(),start);
 // The main timeline selects the actual jump, not the nearest lead-in of another.
 for(const t of [2293.3,2295.9,2289.5]){await seek(t);await waitJump(t);assert(Math.abs(+await detail.getAttribute('data-sample-time')-t)<.03);}
 await seek(2291.6);await seek(2297.6);await seek(2292.7);await waitJump(2292.7);assert(Math.abs(+await detail.getAttribute('data-sample-time')-2292.7)<.03);
 await page.locator('#jumpLoop').click();const loopJump=await selected();await page.evaluate(()=>{window.jumpTrace=[];new MutationObserver(()=>{const g=document.querySelector('#jumpGraph');if(g)window.jumpTrace.push([+g.getAttribute('aria-valuenow'),+document.querySelector('#jumpInspector').dataset.jumpStart,+document.querySelector('#seek').value]);}).observe(document.querySelector('#jumpInspector'),{attributes:true,attributeFilter:['data-sample-time']});});await page.locator('#play').click();try{await page.waitForFunction(()=>window.jumpTrace.some((a,i,l)=>i>0&&l[i-1][0]>a[0]+20)&&window.jumpTrace.some(a=>a[0]>20),null,{timeout:15000});}catch(e){console.log('Loop debug',await page.evaluate(()=>({trace:window.jumpTrace.slice(-20),status:document.querySelector('#reviewLoopStatus').textContent,play:document.querySelector('#play').outerHTML,seek:document.querySelector('#seek').value})));throw e;}assert.equal(await selected(),loopJump);assert(await page.evaluate(t=>window.jumpTrace.every(a=>a[1]===t),loopJump));await page.locator('#play').click();
 await page.screenshot({path:'/tmp/jump-follow-desktop.png'});
 await page.locator('#fullscreen').click();await page.waitForFunction(()=>!!document.fullscreenElement||document.querySelector('#viewer').classList.contains('immersive'));await seek(2294.4);await waitJump(2294.4);await page.locator('#fullscreen').click();
 await page.setViewportSize({width:390,height:844});await graph.scrollIntoViewIfNeeded();const c=await pt(180,135),d=await pt(520,135);await page.mouse.move(c.x,c.y);await page.mouse.down();const mobileFirst=await time();await page.mouse.move(d.x,d.y,{steps:6});await page.mouse.up();assert(await time()>mobileFirst);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:'/tmp/jump-follow-mobile.png'});
 assert.deepEqual(errors,[]);console.log('PASS real Goldbhop WR: hover readout, drag, exact frame step, repeat, auto-select on rapid timeline seeks, fullscreen and mobile viewport');
}finally{await browser.close();}
