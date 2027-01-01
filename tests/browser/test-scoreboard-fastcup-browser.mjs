import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {chromium} from 'playwright';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404})});
 await page.addInitScript(()=>{window.replayMessages=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==='load')this.addEventListener('message',e=>{const d=e.data;if(d.kind==='preview'||d.kind==='loaded')window.replayMessages.push({kind:d.kind,meta:d.meta,at:performance.now()})});return post.call(this,m,...a);};});
 await page.goto(process.env.REPLAY_URL);
 await page.locator('#demo').setInputFiles(process.env.REPLAY_DEM);
 await page.waitForFunction(()=>window.replayMessages.some(x=>x.kind==='loaded')&&!document.querySelector('#protocolToggle').disabled,null,{timeout:180000});
 await page.locator('#seek').evaluate(e=>{e.step='any';e.value=1200;e.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.waitForFunction(()=>document.querySelectorAll('.player').length===10&&Number(document.querySelector('#scoreCT').textContent)>0,null,{timeout:30000});
 await page.locator('#scoreboardToggle').click();
 const columns=await page.locator('#scoreboardColumns th').allTextContents();
 assert(columns.includes('Armor')&&columns.includes('Clip')&&!columns.includes('ADR'));
 assert.match(await page.locator('#scoreboardHint').innerText(),/does not identify per-player armor, magazine counts, or damage dealt/i);
 const structure=await page.locator('#scoreboardRows tr').evaluateAll(rows=>rows.map(r=>r.className));
 assert.deepEqual(structure,['scoreboard-team ct',...Array(5).fill('scoreboard-player-row ct'),'scoreboard-round-row','scoreboard-team t',...Array(5).fill('scoreboard-player-row t')]);
 assert.deepEqual(await page.locator('#scoreboardRounds button').allTextContents(),['1','2'],'unscored knife/warmup is not an official round');
 const cells=await page.locator('#scoreboardRows .scoreboard-player-row').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>({text:c.textContent,title:c.title}))));
 for(const row of cells){
  assert.equal(row[columns.indexOf('Armor')].text,'—');
  assert.equal(row.length,columns.length);
  assert(['—','N/A'].includes(row[columns.indexOf('Clip')].text));
 }
 const layout=await page.locator('.scoreboard-scroll').evaluate(e=>({scroll:e.scrollHeight,client:e.clientHeight,width:e.clientWidth,scrollWidth:e.scrollWidth}));
 console.log('desktop layout',layout,'rounds',await page.locator('#scoreboardRounds button').count());
 assert(layout.scroll<=layout.client+1);assert(layout.scrollWidth<=layout.width+1);
 await page.screenshot({path:'/tmp/scoreboard-fastcup-score.png'});
 await page.locator('[data-score-tab="combat"]').click();
 const detail=await page.locator('#scoreboardColumns th').allTextContents(),idx=detail.indexOf('Observed HP lost');
 assert(idx>=0&&!detail.includes('ADR'));
 assert(await page.locator('#scoreboardRows .scoreboard-player-row').evaluateAll((rows,n)=>rows.every(r=>r.cells.length===n),detail.length));
 const observed=await page.locator('#scoreboardRows .scoreboard-player-row').evaluateAll((rows,i)=>rows.map(r=>r.cells[i].textContent),idx);
 assert(observed.some(n=>Number(n)>0));assert.match(await page.locator('#scoreboardHint').innerText(),/not damage dealt/);
 console.log('Observed HP lost',observed);
 for(const tab of ['duels','weapons','economy','match']){await page.locator('[data-score-tab="'+tab+'"]').click();const labels=await page.locator('#scoreboardColumns th').allTextContents();assert(!labels.includes('ADR'));assert(await page.locator('#scoreboardRows .scoreboard-player-row').evaluateAll((rows,n)=>rows.every(r=>r.cells.length===n),labels.length));}
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/scoreboard-fastcup-mobile.png'});
 assert(await page.locator('#scoreboardRounds').count());assert(await page.locator('.scoreboard-scroll').evaluate(e=>e.scrollWidth>=e.clientWidth));
 assert.deepEqual(errors,[]);console.log('PASS actual Fastcup scoreboard, round strip placement, missing stat semantics, observed HP loss, desktop/mobile layout');
}finally{await browser.close();}
