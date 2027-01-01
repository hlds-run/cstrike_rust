import {chromium} from 'playwright';import assert from 'node:assert/strict';import {examples} from '../../src/browser/playback/replay-examples.js';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']});
const url=process.env.REPLAY_URL||'http://127.0.0.1:8781/';
try{
 const page=await browser.newPage();let requests=0;
 await page.route(examples[0].demo.url,async r=>{requests++;await new Promise(resolve=>setTimeout(resolve,1500));await r.fulfill({status:404}).catch(()=>{});});
 await page.goto(new URL('?example=https%3A%2F%2Fexample.com%2Fprivate.dem',url).href);
 await page.waitForTimeout(100);assert.equal(requests,0);
 await page.locator('[data-example="navi-fx-dust2"]').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Downloading'));
 await page.locator('#cancel').click();assert.equal(await page.locator('#status').textContent(),'Example download cancelled.');assert(!page.url().includes('example='));
 await page.locator('[data-example="navi-fx-dust2"]').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('HTTP 404'));
 assert.equal(await page.locator('#progress').isVisible(),false);assert.equal(await page.locator('#cancel').isVisible(),false);
 console.log('PASS unknown example ignored, cancellation and source failure recover without corrupting player');
}finally{await browser.close()}
