import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {examples} from '../../src/browser/playback/replay-examples.js';
const {REPLAY_CATALOG,REPLAY_ASSETS,REPLAY_BSP,REPLAY_WAD,REPLAY_URL}=process.env;assert(REPLAY_CATALOG&&REPLAY_ASSETS&&REPLAY_BSP&&REPLAY_WAD);const url=REPLAY_URL||'http://127.0.0.1:8781/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]}),errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),file=name==='manifest.json'?REPLAY_CATALOG:name==='maps/de_dust2.bsp'?REPLAY_BSP:name==='maps/de_dust2.wad'?REPLAY_WAD:REPLAY_ASSETS+'/'+name;const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});});
 const paths=new Map([[examples[0].demo.url,'/tmp/replay-example-dust2.dem'],[examples[1].demo.url,'/tmp/replay-example-kz.dem'],[examples[1].bsp.url,'/tmp/replay-example-kz.bsp'],...examples[1].sky.map(a=>[a.url,'/tmp/replay-example-kz-skies/'+a.url.split('/').at(-1)])]);
 for(const [remote,local] of paths)await page.route(remote,async r=>r.fulfill({body:await fs.readFile(local),headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}));
 await page.goto(new URL('?example=kz-highblock',url).href);await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='kz_ea_highblock'&&document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:100000});
 await page.waitForFunction(()=>+document.querySelector('#view3d').dataset.replayFrameTime>688.0);await page.keyboard.press('Space');
 const ammo=page.locator('#observedStats .metric.ammo');assert.equal(await ammo.innerText(),'12 / 24');assert.equal(await ammo.getAttribute('data-clip-source'),'CurWeapon');
 async function seek(t,txt,source){
  // Use the ordinary seek handler at full precision; the visible range's .1s
  // step is intentionally coarse, while recorded-frame hotkeys seek exactly.
  await page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},String(t));
  await page.waitForFunction(([text,source])=>{const a=document.querySelector('#observedStats .metric.ammo');return a?.textContent===text&&a?.dataset.clipSource===source;},[txt,source],{timeout:30000});
 }
 await seek(687.72,'12 / —','weapon_data_t');assert((await ammo.getAttribute('title')).includes('recorded weapon_data_t'));
 await seek(688,'12 / 24','CurWeapon');
 await seek(756.31,'11 / 24','weapon_data_t');await seek(756.32,'11 / 24','CurWeapon');
 await seek(781.78,'6 / 24','CurWeapon');assert(await page.locator('#observedStats').getByText('Reloading',{exact:true}).isVisible());await page.screenshot({path:'/tmp/replay-local-hud-desktop.png'});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/replay-local-hud-mobile.png'});assert(await ammo.isVisible());assert(await page.locator('#observedStats').getByText('Reloading',{exact:true}).isVisible());
 await seek(784.481,'12 / 24','weapon_data_t');assert.equal(await page.locator('#observedStats').getByText('Reloading',{exact:true}).count(),0);
 await seek(784.6,'12 / 18','CurWeapon');await page.locator('#scoreboardToggle').click();await page.locator('[data-score-tab="economy"]').click();const clipCell=page.locator('#scoreboardRows .scoreboard-player-row').first().locator('td').nth(4);assert.equal(await clipCell.innerText(),'12');assert((await clipCell.getAttribute('title')).includes('CurWeapon'));await page.locator('#scoreboardClose').click();
 await seek(859.0,'— / —','unavailable');await seek(781.78,'6 / 24','CurWeapon');assert(await page.locator('#observedStats').getByText('Reloading',{exact:true}).isVisible());
 await page.setViewportSize({width:1440,height:900});await page.goto(new URL('?example=navi-fx-dust2',url).href);await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='de_dust2'&&document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:100000});assert.equal(await page.locator('#observedStats .metric.ammo').getAttribute('data-clip-source'),'unavailable');assert.equal(await page.locator('#observedStats').getByText('Reloading',{exact:true}).count(),0);
 assert.deepEqual(errors,[]);console.log('PASS actual KZ initial clip, exact packet/HUD precedence, reload, reserve, economy tooltip, mobile, rewind and HLTV isolation');
}finally{await browser.close()}
