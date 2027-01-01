import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {REPLAY_DEM,REPLAY_URL}=process.env;assert(REPLAY_DEM);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/stock-assets/v1/**',r=>r.fulfill({status:404}));
 await page.goto(REPLAY_URL||'http://127.0.0.1:8782/');await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:90000});await page.locator('#protocolToggle').click();
 async function select(group,name,id){
   await page.locator('#protocolGroup').selectOption(group);await page.locator('#protocolFilter').fill(name);
   const button=page.locator('#protocolRows button').filter({hasText:new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+group+' · '+id+'$')});
   await button.first().click();
   await page.waitForFunction(()=>document.querySelector('#protocolOccurrenceSummary').textContent.includes('of'),null,{timeout:90000});
 }
 async function exportPage(){const pending=page.waitForEvent('download');await page.locator('#protocolExport').click();const dl=await pending;return JSON.parse(await fs.readFile(await dl.path(),'utf8'));}
 await select('Service','svc_pings','17');
 let row=page.locator('.protocol-occurrence').first();await row.locator('.protocol-fields>summary').click();
 assert.match(await row.locator('.protocol-packet-summary').textContent(),/Packet #/);
 const exported=await exportPage(),ping=exported.occurrences[0].records[0].fields;
 assert.equal(exported.occurrences[0].match,'indexedOccurrence');assert(ping.originalPacket);
 assert.equal(await row.locator('.protocol-packet-pings tbody tr').count(),ping.players.length);
 const first=await row.locator('.protocol-packet-pings tbody tr').first().locator('td').allTextContents();
 assert.deepEqual(first,[ping.players[0].slot,ping.players[0].wireSlot,ping.players[0].ping,ping.players[0].loss].map(String));
 await row.getByText('Full packet JSON',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.protocol-occurrence pre'));assert.deepEqual(JSON.parse(await row.locator('pre').textContent()),ping);
 await page.screenshot({path:'/tmp/replay-ping-receipt-desktop.png'});
 await select('Service','svc_event','3');
 const multi=await page.locator('.protocol-occurrence').evaluateAll(rows=>rows.findIndex(r=>r.querySelectorAll('.protocol-packet-event').length>1));assert(multi>=0);
 row=page.locator('.protocol-occurrence').nth(multi);await row.locator('.protocol-fields>summary').click();
 const entries=row.locator('.protocol-packet-event'),e=entries.first();
 await e.locator('summary').first().click();await e.getByText('Full event JSON',{exact:true}).click();await page.waitForFunction(()=>document.querySelector('.protocol-packet-event[open] pre'));
 const event=JSON.parse(await e.locator('pre').textContent()),packet=(await exportPage()).occurrences[multi].records[0].fields;
 assert(packet.originalPacket&&packet.eventCount>1);assert.equal(await entries.count(),packet.retainedEventCount);assert.deepEqual(event,packet.events[0]);
 assert.equal(event.sourcePacketSequence,packet.sourcePacketSequence);assert.equal(event.packetEventOrdinal,0);assert('wireArguments'in event&&'delayWirePresent'in event);
 // Independent per-entry seek uses the original scheduled event timestamp.
 assert(await e.locator('.packet-event-seek').isVisible());
 await e.getByText('Full event JSON',{exact:true}).click();await page.setViewportSize({width:390,height:844});await e.locator('summary').first().scrollIntoViewIfNeeded();assert(await page.locator('#protocolOccurrences').evaluate(e=>e.clientHeight>=160));await page.screenshot({path:'/tmp/replay-event-receipt-mobile.png'});
 assert(await page.locator('#protocolDialog').evaluate(e=>e.getBoundingClientRect().width<=innerWidth));
 await e.locator('.packet-event-seek').click();assert(!(await page.locator('#protocolDialog').isVisible()));
 await page.waitForFunction(t=>Math.abs(Number(document.querySelector('#seek').value)-t)<.15,event.time,{timeout:30000});
 await page.locator('#mobileMore').click();await page.locator('#protocolToggle').click();
 await page.locator('#protocolGroup').selectOption('Client event');await page.locator('#protocolFilter').fill('events/ak47.sc');await page.locator('#protocolRows button').first().click();
 await page.waitForFunction(()=>document.querySelector('#protocolOccurrenceSummary').textContent.includes('of'));
 const client=page.locator('.protocol-occurrence').first();await client.locator('.protocol-fields>summary').click();const field=JSON.parse(await client.locator('pre').textContent());
 assert(Number.isInteger(field.sourcePacketSequence)&&Number.isInteger(field.packetPayloadOffset));assert(field.wireArguments);
 assert.deepEqual(errors,[]);console.log('PASS actual original ping table, per-event packet details, selected wire fields, seek, JSON and mobile');
}finally{await browser.close();}
