import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {REPLAY_DEM,REPLAY_POV,REPLAY_URL}=process.env;assert(REPLAY_DEM);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/stock-assets/v1/**',r=>r.fulfill({status:404}));
 await page.goto(REPLAY_URL||'http://127.0.0.1:8781/');await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:90000});
 await page.locator('#seek').fill('1500');if(!(await page.locator('#protocolToggle').isVisible()))await page.locator('#mobileMore').click();await page.locator('#protocolToggle').click();await page.locator('#protocolCurrentSnapshot').click();
 await page.waitForFunction(()=>document.querySelectorAll('#snapshotRows .snapshot-entity').length===16,null,{timeout:60000});
 const header=await page.locator('#snapshotHeading').innerText();assert(header.includes('Frame'));assert((await page.locator('#snapshotSource').innerText()).includes('source packet'));
 assert((await page.locator('#protocolSnapshotView').innerText()).includes('not the original packet delta mask'));
 await page.locator('#snapshotRows .snapshot-entity summary').first().click();assert((await page.locator('#snapshotRows .snapshot-field-table').first().innerText()).includes('origin[0]'));
 await page.screenshot({path:'/tmp/replay-snapshot-desktop.png'});
 const first=await page.locator('#snapshotRows summary').first().innerText();await page.locator('#snapshotNextPage').click();
 await page.waitForFunction(()=>document.querySelector('#snapshotPageSummary').textContent.startsWith('17–'));assert.notEqual(await page.locator('#snapshotRows summary').first().innerText(),first);
 await page.locator('#snapshotPreviousPage').click();await page.waitForFunction(()=>document.querySelector('#snapshotPageSummary').textContent.startsWith('1–16'));assert.equal(await page.locator('#snapshotRows summary').first().innerText(),first);
 const match=first.match(/^#(\d+)/);assert(match);await page.locator('#snapshotFilter').fill(match[1]);await page.waitForFunction(()=>document.querySelector('#snapshotRows').children.length===1&&document.querySelector('#snapshotRows details').open);assert((await page.locator('#snapshotPageSummary').innerText()).includes('1 matching entity'));
 const pending=page.waitForEvent('download');await page.locator('#snapshotExport').click();const dl=await pending;const exported=JSON.parse(await fs.readFile(await dl.path(),'utf8'));
 assert.equal(exported.stateKind,'storedDecodedSnapshot');assert.equal(exported.entities.length,1);assert.equal(exported.entities[0].entityId,Number(match[1]));assert(exported.schemas[exported.entities[0].schema].fields.length>20);assert(exported.storedTime<=1500.2);assert.equal(exported.sourceDecodeValid,true);
 await page.locator('#snapshotSchemas summary').click();assert((await page.locator('#snapshotSchemaFields').innerText()).includes('significantBits'));
 await page.locator('#snapshotNextFrame').click();await page.waitForFunction(h=>document.querySelector('#snapshotHeading').textContent!==h&&document.querySelector('#snapshotHeading').textContent.includes('Frame'),header);assert.notEqual(await page.locator('#snapshotHeading').innerText(),header);
 await page.locator('#snapshotPreviousFrame').click();await page.waitForFunction(h=>document.querySelector('#snapshotHeading').textContent===h,header);
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/replay-snapshot-mobile.png'});assert(await page.locator('#protocolDialog').evaluate(e=>e.getBoundingClientRect().width<=innerWidth));assert(await page.locator('#snapshotExport').isVisible());
 await page.locator('#snapshotBack').click();assert(await page.locator('#protocolBody').isVisible());await page.locator('#protocolGroup').selectOption('Entity snapshot');await page.getByRole('button',{name:/Stored entity frames/}).click();await page.waitForFunction(()=>document.querySelectorAll('.snapshot-open').length===100);await page.locator('.snapshot-open').first().click();await page.waitForFunction(()=>document.querySelector('#snapshotHeading').textContent.startsWith('Frame 1 /'));assert(await page.locator('#snapshotPreviousFrame').isDisabled());assert(await page.locator('#snapshotNextFrame').isEnabled());
 await page.locator('#snapshotSeek').click();assert(!(await page.locator('#protocolDialog').isVisible()));
 if(REPLAY_POV){await page.locator('#demo').setInputFiles(REPLAY_POV);await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:90000});if(!(await page.locator('#protocolToggle').isVisible()))await page.locator('#mobileMore').click();await page.locator('#protocolToggle').click();await page.locator('#protocolCurrentSnapshot').click();await page.waitForFunction(()=>document.querySelector('#snapshotHeading').textContent.includes('Frame'));assert((await page.locator('#snapshotHeading').innerText()).includes('736'));assert.equal(await page.locator('#snapshotFilter').inputValue(),'');}
 assert.deepEqual(errors,[]);console.log('PASS actual frame explorer, current/exact snapshot, entity paging/filter, schema, JSON export, seek, mobile, new POV reset');
}finally{await browser.close()}
