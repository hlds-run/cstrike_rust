import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {REPLAY_DEM,REPLAY_URL}=process.env;assert(REPLAY_DEM);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/stock-assets/v1/**',r=>r.fulfill({status:404}));
 await page.goto(REPLAY_URL||'http://127.0.0.1:8781/');
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:90000});
 await page.locator('#protocolToggle').click();
 async function select(group,name){
   await page.locator('#protocolGroup').selectOption(group);await page.locator('#protocolFilter').fill(name);
   await page.locator('#protocolRows tr').filter({has:page.getByRole('button',{name:new RegExp('^'+name.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&'))})}).first().locator('button').click();
   await page.waitForFunction(()=>document.querySelector('#protocolOccurrenceSummary').textContent.includes('of')||document.querySelector('#protocolOccurrenceSummary').textContent==='No indexed timestamps.',null,{timeout:60000});
 }
 await select('User','DeathMsg');
 assert.equal(await page.locator('.protocol-occurrence').count(),100);
 const first=page.locator('.protocol-occurrence').first();
 await first.locator('summary').click();
 const fields=JSON.parse(await first.locator('pre').textContent());
 assert.equal(fields.killer,6);assert.equal(fields.victim,10);assert.equal(fields.headshot,true);
 const downloadPromise=page.waitForEvent('download');await page.locator('#protocolExport').click();const dl=await downloadPromise;
 const exported=JSON.parse(await fs.readFile(await dl.path(),'utf8'));assert.equal(exported.name,'DeathMsg');assert.equal(exported.occurrences.length,100);
 assert.deepEqual(exported.occurrences[0].records[0].fields,fields);
 await page.screenshot({path:'/tmp/replay-protocol-fields-desktop.png'});
 await page.locator('#protocolNext').click();await page.waitForFunction(()=>document.querySelector('#protocolOccurrenceSummary').textContent.startsWith('101'));
 await page.locator('#protocolPrev').click();await page.waitForFunction(()=>document.querySelector('#protocolOccurrenceSummary').textContent.startsWith('1–100'));
 await select('Director','EVENT');
 await page.locator('.protocol-occurrence details summary').first().click();const director=JSON.parse(await page.locator('.protocol-occurrence pre').first().textContent());assert.equal(director.primary,6);
 await select('Temp entity','TE_SMOKE');
 await page.locator('.protocol-occurrence details summary').first().click();assert.equal(JSON.parse(await page.locator('.protocol-occurrence pre').first().textContent()).frameRate,6);
 await select('Service','svc_sound');
 await page.locator('.protocol-occurrence details summary').first().click();assert(JSON.parse(await page.locator('.protocol-occurrence pre').first().textContent()).channel>=0);
 await select('Client event','events/ak47.sc');
 await page.locator('.protocol-occurrence details summary').first().click();assert.equal(JSON.parse(await page.locator('.protocol-occurrence pre').first().textContent()).script,'events/ak47.sc');
 await select('User','SayText');assert.equal(await page.locator('.protocol-fields').count(),0);assert((await page.locator('#protocolOccurrences').innerText()).includes('Payload excluded'));
 await page.setViewportSize({width:390,height:844});await select('User','DeathMsg');await page.locator('.protocol-occurrence details summary').first().click();
 await page.screenshot({path:'/tmp/replay-protocol-fields-mobile.png'});
 assert(await page.locator('#protocolDialog').evaluate(e=>e.getBoundingClientRect().width<=innerWidth));
 const before=await page.locator('#seek').inputValue();await page.locator('.protocol-occurrence>button:not([disabled])').first().click();assert(!(await page.locator('#protocolDialog').isVisible()));assert.notEqual(await page.locator('#seek').inputValue(),before);
 assert.deepEqual(errors,[]);
 console.log('PASS actual fields, JSON export, pagination, six recorded groups, excluded text, mobile, seek');
}finally{await browser.close()}
