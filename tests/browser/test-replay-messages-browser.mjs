import assert from 'node:assert/strict';import fs from 'node:fs';import {chromium} from 'playwright';import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {messageIndex,displayedAt} from '../../src/browser/hud/replay-messages.js';
const file=process.env.REPLAY_POV;initSync({module:fs.readFileSync(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});const r=new Replay(fs.readFileSync(file));while(!r.step(256)){}const index=messageIndex(JSON.parse(r.display_messages())),meta=JSON.parse(r.metadata());r.free();
const example=index.chat.find(e=>e.time>=meta.playbackStart&&displayedAt(index,e.time+.1).hud.length&&displayedAt(index,e.time+.1).chat.length);assert(example,'matching chat + HUD example missing');
const t=example.time+.1,expected=displayedAt(index,t);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const errors=[];const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));
try{
 await page.route('https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**',r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);assert(await page.locator('#recordedChat').isHidden());assert(await page.locator('#recordedHudText').isHidden());await page.locator('#demo').setInputFiles(file);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:90000});await page.locator('#view2').click();
 await page.locator('#seek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
 await page.waitForFunction(()=>!document.querySelector('#recordedChat').hidden&&!document.querySelector('#recordedHudText').hidden);
 assert((await page.locator('#recordedChat').textContent()).includes(expected.chat.at(-1).text));assert(await page.locator('#recordedHudText > div').count()>0);
 // All controls are native checkbox controls, independent and immediately applied.
 const check=async(id,value)=>page.locator(id).evaluate((e,v)=>{e.checked=v;e.dispatchEvent(new Event('change',{bubbles:true}));},value);
 await check('#chatMessagesToggle',false);assert(await page.locator('#recordedChat').isHidden());assert(await page.locator('#recordedHudText').isVisible());
 await check('#hudMessagesToggle',false);assert(await page.locator('#recordedHudText').isHidden());
 await check('#chatMessagesToggle',true);assert(await page.locator('#recordedChat').isVisible());assert(await page.locator('#recordedHudText').isHidden());
 await check('#hudMessagesToggle',true);assert(await page.locator('#recordedHudText').isVisible());
 await check('#radioCallsToggle',false);assert.equal(await page.locator('#soundStatus').getAttribute('data-radio-enabled'),'false');assert.equal(await page.locator('#soundStatus').getAttribute('data-announcements-enabled'),'true');
 await check('#announcementsToggle',false);assert.equal(await page.locator('#soundStatus').getAttribute('data-announcements-enabled'),'false');await check('#radioCallsToggle',true);assert.equal(await page.locator('#soundStatus').getAttribute('data-radio-enabled'),'true');
 await page.locator('#seek').evaluate(e=>{e.value=e.min;e.dispatchEvent(new Event('input',{bubbles:true}));});await page.locator('#seek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);assert(await page.locator('#recordedChat').isVisible());assert(await page.locator('#recordedHudText').isVisible());
 // CSS animation only in planted state; no render-dependent infinite loop.
 const animation=await page.locator('#bombBadgeIcon').evaluate(e=>{const p=e.closest('.scoreline');p.dataset.bombMode='planted';e.hidden=false;return getComputedStyle(e).animationName;});assert.equal(animation,'planted-bomb-icon-blink');
 await page.setViewportSize({width:390,height:844});await page.locator('.field').scrollIntoViewIfNeeded();const box=await page.locator('#recordedChat').boundingBox(),field=await page.locator('.field').boundingBox();assert(box.x>=field.x&&box.x+box.width<=field.x+field.width);
 assert.deepEqual(errors,[]);console.log('PASS actual POV chat/HUD display, independent toggles, separate radio/announcement controls, seek, mobile containment and C4 animation');
}finally{await browser.close();}
