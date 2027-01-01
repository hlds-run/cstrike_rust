import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const ROOT=process.env.REPLAY_URL||'http://127.0.0.1:8799/',ASSETS=process.env.REPLAY_ASSETS||'/tmp/round-outcome-assets',WEB=process.env.REPLAY_WEB||'/tmp/pov-audio-web';
const base='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/auto-radar-chrome/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--disable-dev-shm-usage']});
const errors=[];
async function open(file,synthetic=false){
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route(base+'**',async r=>{
  const name=r.request().url().slice(base.length),body=await fs.readFile(ASSETS+'/'+name).catch(()=>null);
  return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});
 });
 if(synthetic)await page.route('**/worker.js',async r=>{
  const original=await fs.readFile(WEB+'/worker.js','utf8');
  // Explicit synthetic typed actor, not a purported player from the original recording.
  const patch=`const send=self.postMessage.bind(self);self.postMessage=(m,...rest)=>{if((m.kind==="loaded"||m.kind==="preview")&&m.meta.localSlot===1)m.events.push({time:m.meta.start,kind:"team",slot:2,team:"CT"});if(m.kind==="frame"&&m.frame.pov){const p=m.frame.players.find(x=>x.slot===1)||{origin:m.frame.pov.simulationOrigin||m.frame.pov.origin,angles:m.frame.pov.angles,solid:3,model:"gign"};m.frame.players=m.frame.players.filter(x=>x.slot!==2);m.frame.players.push({...p,slot:2,name:"Synthetic teammate",solid:3});m.frame.roster=(m.frame.roster||[]).filter(x=>x.slot!==2);m.frame.roster.push({slot:2,name:"Synthetic teammate"});}return send(m,...rest);};\n`;
  await r.fulfill({contentType:'application/javascript',body:patch+original});
 });
 await page.goto(ROOT);
 await page.locator('#demo').setInputFiles(file);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!!document.querySelector('#recordedSettings'),null,{timeout:120000});
 await page.locator('#observerSettings > summary').click();
 await page.locator('#recordedSettings > summary').click();
 return page;
}
async function seek(page,t){await page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);}
async function unknowns(page){
 for(const name of ['cl_righthand','cl_crosshair_size','cl_crosshair_color','cl_crosshair_translucent','cl_bob'])assert.equal(await page.locator('[data-cvar="'+name+'"]').textContent(),'Not recorded');
}
try{
 const ak='/tmp/cvar-audit-ak.dem',hltv='/tmp/auto-radar-test.dem';
 let p=await open(ak);
 await seek(p,1391.4485107421842);
 await p.waitForFunction(()=>document.querySelector('[data-recorded-actions]')?.dataset.recordedActions.split(',').includes('Attack'),null,{timeout:30000});
 await unknowns(p);
 assert.equal(await p.locator('[data-recorded-fov]').getAttribute('data-recorded-fov'),'90');
 const actual=await p.locator('[data-recorded-actions]').textContent();
 assert(actual.includes('Attack')&&actual.includes('Forward'));
 assert((await p.locator('#recordedSettings').textContent()).includes('0 validated assignments among 383 console records'));
 await p.screenshot({path:'/tmp/recorded-settings-ak-actual.png'});
 await p.close();
 p=await open(hltv);
 await unknowns(p);
 assert.equal(await p.locator('[data-recorded-actions]').getAttribute('data-recorded-actions'),'unknown');
 assert((await p.locator('#recordedSettings').textContent()).includes('HLTV does not contain individual player client settings'));
 await p.screenshot({path:'/tmp/recorded-settings-hltv-actual.png'});
 await p.close();
 p=await open(ak,true);
 await seek(p,1391.4485107421842);
 await p.waitForFunction(()=>document.querySelector('[data-recorded-actions]')?.dataset.recordedActions.split(',').includes('Attack'),null,{timeout:30000});
 await p.locator('.player[data-slot="2"]').click({force:true});
 await p.waitForFunction(()=>document.querySelector('[data-recorded-actions]')?.dataset.recordedActions==='unknown'&&document.querySelector('#observedName')?.textContent==='Synthetic teammate',null,{timeout:30000});
 await unknowns(p);
 await p.screenshot({path:'/tmp/recorded-settings-synthetic-teammate.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS real AK POV FOV 90 / '+actual+', unknown visual cvars; real Dust II HLTV no local client settings or actions; synthetic remote selection not attributed to recorder; no JS errors.');
}finally{await browser.close();}
