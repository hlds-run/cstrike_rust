import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {examples} from '../../src/browser/playback/replay-examples.js';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
const {REPLAY_CATALOG,REPLAY_ASSETS,REPLAY_BSP,REPLAY_WAD,REPLAY_URL}=process.env;
assert(REPLAY_CATALOG&&REPLAY_ASSETS&&REPLAY_BSP&&REPLAY_WAD);
const url=REPLAY_URL||'http://127.0.0.1:8782/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const decoder=new Replay(await fs.readFile('/tmp/replay-example-kz.dem'));while(!decoder.step(256)){}
const cues=JSON.parse(decoder.effect_events()).filter(e=>e.kind==='shell'&&e.source==='recordedLocalPrediction');assert.equal(cues.length,9);
const first=cues[0].time,second=cues[1].time;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{
  const name=r.request().url().slice(root.length),file=name==='manifest.json'?REPLAY_CATALOG:name==='maps/de_dust2.bsp'?REPLAY_BSP:name==='maps/de_dust2.wad'?REPLAY_WAD:REPLAY_ASSETS+'/'+name;
  const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});
 });
 const ex=examples[1],paths=new Map([[examples[0].demo.url,'/tmp/replay-example-dust2.dem'],[ex.demo.url,'/tmp/replay-example-kz.dem'],[ex.bsp.url,'/tmp/replay-example-kz.bsp'],...ex.sky.map(a=>[a.url,'/tmp/replay-example-kz-skies/'+a.url.split('/').at(-1)])]);
 for(const [remote,local] of paths) await page.route(remote,async r=>r.fulfill({body:await fs.readFile(local),headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}));
 await page.goto(new URL('?example=kz-highblock&t=753.715&slot=1&paused=1',url).href);
 const camera=()=>page.locator('#view3d').getAttribute('data-camera-pose').then(JSON.parse);
 const waitShell=(count,hand=true)=>page.waitForFunction(([count,hand])=>{const el=document.querySelector('#view3d'),p=JSON.parse(el.dataset.cameraPose||'{}');return p.recorded&&p.localShells?.length===count&&p.localShells.every(s=>s.rightHand===hand);},[count,hand],{timeout:100000});
 await waitShell(1);const initial=(await camera()).localShells[0];assert.equal(initial.time,first);assert.equal(initial.attachment,1);assert(initial.estimatedTrajectory&&initial.estimatedAttachment);assert.equal(initial.viewModel,'models/v_usp.mdl');
 assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play');
 const seek=async time=>{
  await page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=String(t);e.dispatchEvent(new Event('input',{bubbles:true}));},time);
  await page.waitForFunction(t=>Math.abs(Number(document.querySelector('#view3d').dataset.replayFrameTime)-t)<.05,time,{timeout:30000});
 };
 await seek(first+.16);await waitShell(1);const later=(await camera()).localShells[0];assert.deepEqual(later.origin,initial.origin);assert.notDeepEqual(later.position,initial.position);
 await seek(first-.08);await waitShell(0);await seek(first+.16);await waitShell(1);assert.deepEqual((await camera()).localShells[0],later);
 await seek(second+.06);await waitShell(2);assert.equal((await camera()).localShells.find(s=>s.time===first).time,first);
 const settings=page.locator('#observerSettings');
 await settings.locator('summary').click();await page.locator('#rightHand').selectOption('left');await waitShell(2,false);
 const left=(await camera()).localShells.find(s=>s.time===first);assert.notDeepEqual(left.origin,initial.origin);
 await page.locator('#rightHand').selectOption('right');await waitShell(2);
 await page.locator('#gpuBackend').selectOption('webgl2');
 await page.waitForFunction(()=>document.querySelector('#view3d').dataset.backend==='webgl2',null,{timeout:100000});await waitShell(2);
 await page.locator('#renderThread').selectOption('main');
 await page.waitForFunction(()=>document.querySelector('#view3d').dataset.thread==='main',null,{timeout:100000});await waitShell(2);
 await settings.locator('summary').click();
 await page.setViewportSize({width:390,height:844});await waitShell(2);
 await page.screenshot({path:'/tmp/replay-local-shell-mobile.png'});
 await page.setViewportSize({width:1440,height:900});
 await page.goto(new URL('?example=navi-fx-dust2&t=89.287&slot=5&paused=1',url).href);
 await page.waitForFunction(()=>{const p=JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}');return p.recorded===false&&p.localShells?.length===0;},null,{timeout:100000});
 assert.deepEqual(errors,[]);
 console.log('PASS actual KZ source-time shell attachment, movement, rewind, selected hand, WebGPU/WebGL2 worker/main, mobile and no HLTV local shell');
}finally{decoder.free();await browser.close();}
