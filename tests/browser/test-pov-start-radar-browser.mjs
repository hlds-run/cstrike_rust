import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {examples} from '../../src/browser/playback/replay-examples.js';
import {ReplayRadar,radarActors} from '../../src/browser/radar/replay-radar.js';
import {initSync,Replay,map_geometry_with_samples} from '../../src/browser/playback/pkg/cstrike_web.js';
const {REPLAY_CATALOG,REPLAY_ASSETS,REPLAY_URL}=process.env;assert(REPLAY_CATALOG&&REPLAY_ASSETS);
const demo='/tmp/replay-example-kz.dem',bsp='/tmp/replay-example-kz.bsp';
initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const replay=new Replay(await fs.readFile(demo));while(!replay.step(256)){};
const meta=JSON.parse(replay.metadata()),start=meta.playbackStart;
assert(Math.abs(start-687.7185668945312)<.0001);
assert(Math.abs(meta.end-start-172.3497314453125)<.001);
replay.frame(start);
const file=JSON.parse(replay.protocol_occurrences('Demo record','1',0)).details[0].records[0].fields;
const first=JSON.parse(replay.frame(start));assert.equal(file.fileTime,0);
assert.deepEqual(first.pov.origin,file.viewOrigin);assert.deepEqual(first.pov.simulationOrigin,file.simulationOrigin);
assert.deepEqual(first.players[0].origin,[0,0,0]);assert.deepEqual(radarActors(first)[0].origin,file.simulationOrigin);
const seeds=JSON.parse(replay.overview_seeds());assert(seeds.length>200);assert(seeds.every(p=>p.some(x=>x!==0)));
const geometry=JSON.parse(map_geometry_with_samples(await fs.readFile(bsp),JSON.stringify(seeds),meta.mapCrc));
assert(geometry.playable.cells.length>20000);const radar=new ReplayRadar();radar.setMap(geometry.polygons,geometry.sites,geometry.landmarks,geometry.playable);
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',url=REPLAY_URL||'http://127.0.0.1:8781/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(name==='manifest.json'?REPLAY_CATALOG:REPLAY_ASSETS+'/'+name).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404})});
 const paths=new Map([[examples[1].demo.url,demo],[examples[1].bsp.url,bsp],...examples[1].sky.map(a=>[a.url,'/tmp/replay-example-kz-skies/'+a.url.split('/').at(-1)])]);
 for(const [remote,local] of paths)await page.route(remote,async r=>r.fulfill({body:await fs.readFile(local),headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}));
 async function open(query,t){
  await page.goto(new URL(query,url).href);
  await page.waitForFunction(t=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-t)<.03&&document.querySelector('#radarCanvas').dataset.geometry==='playable',t,{timeout:100000});
  assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play');
  assert(Math.abs(Number(await page.locator('#seek').getAttribute('min'))-start)<.01);
  assert.equal(await page.locator('#povDuration').textContent(),'/ 02:52');
 }
 async function marker(id,t,compact){
  const f=JSON.parse(replay.frame(t)),actor=radarActors(f).find(p=>p.slot===1);
  const c=page.locator(id);
  const [w,h]=await c.evaluate(c=>[c.clientWidth,c.clientHeight]),project=radar.projection(w,h,[actor],compact),expected=project(actor.origin),wrong=project([0,0,0]);
  assert(Math.hypot(expected[0]-wrong[0],expected[1]-wrong[1])>20);
  const colors=await c.evaluate((c,{expected,wrong,radius})=>{
   const ctx=c.getContext('2d'),scale=c.width/c.clientWidth;
   function ring([x,y]){let white=0;for(let i=-radius-2;i<=radius+2;i++)for(let j=-radius-2;j<=radius+2;j++){const d=Math.hypot(i,j);if(Math.abs(d-radius)>2)continue;const [r,g,b]=ctx.getImageData(Math.round((x+i)*scale),Math.round((y+j)*scale),1,1).data;if(r>210&&g>210&&b>210)white++;}return white;}
   return [ring(expected),ring(wrong)];
  },{expected,wrong,radius:compact?7:9});
  assert(colors[0]>12,'selected marker not located at recorded simulation position: '+colors);
  assert(colors[1]<5,'stale zero-origin marker: '+colors);
  console.log('actual marker pixels',id,t,actor.origin,expected,colors);
 }
 await open('?example=kz-highblock&paused=1',start);
 assert.equal(await page.locator('#povElapsed').textContent(),'00:00');await marker('#radarCanvas',start,true);
 await open('?example=kz-highblock&t=685.19&paused=1',meta.start+685.19);
 assert.equal(await page.locator('#povElapsed').textContent(),'00:00');
 await open('?example=kz-highblock&t=753.715&slot=1&paused=1',meta.start+753.715);
 assert.equal(await page.locator('#povElapsed').textContent(),'01:08');
 await marker('#radarCanvas',meta.start+753.715,true);await page.locator('#radarCanvas').screenshot({path:'/tmp/replay-pov-radar-fixed.png'});
 await page.locator('#view2').click();await page.waitForFunction(()=>document.querySelector('#canvas').dataset.geometry==='playable');await marker('#canvas',meta.start+753.715,false);
 await page.locator('#view3').click();await page.waitForFunction(()=>Math.abs(+document.querySelector('#view3d').dataset.replayFrameTime-(2.618495464324951+753.715))<.03);
 await page.locator('#shareMoment').click();const shared=new URL(await page.locator('#shareLinkValue').inputValue());assert.equal(shared.searchParams.get('clock'),'playback');assert(Math.abs(+shared.searchParams.get('t')-68.615)<.02);
 await open(shared.search,meta.start+753.715);
 await page.setViewportSize({width:390,height:844});await page.locator('#demo').setInputFiles(demo);
 await page.waitForFunction(()=>document.querySelector('#mapname').textContent==='kz_ea_highblock'&&Math.abs(Number(document.querySelector('#seek').min)-687.71857)<.01);
 assert.equal(await page.locator('#time').textContent(),'00:00 / 02:52');
 assert(!new URL(page.url()).searchParams.has('clock'));
 assert.deepEqual(errors,[]);console.log('PASS real file Playback t=0, legacy and normalized links, both radar canvases, local upload');
}finally{await browser.close();replay.free();}
