import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const backend=process.env.BACKEND||'webgpu',base=process.env.REPLAY_URL||'http://127.0.0.1:8781/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const assets=process.env.REPLAY_ASSETS;assert(assets);
const DEM=process.env.REPLAY_DEM||'/tmp/scoreboard-train.dem';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:(process.env.CHROMIUM_FLAGS||'').split(' ').filter(Boolean)});
const errors=[];
async function setup(){
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{
  const name=r.request().url().slice(root.length),body=await fs.readFile(name==='manifest.json'?(process.env.REPLAY_CATALOG||assets+'/manifest.json'):assets+'/'+name).catch(()=>null);
  return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:name==='manifest.json'?'application/json':'application/octet-stream'}:{status:404});
 });
 return page;
}
try{
 // Actual matching Fastcup HLTV match: upload through the user's entry point;
 // the user may have a separate client POV recording of the same match.
 const page=await setup();
 await page.goto(base);
 await page.locator('#demo').setInputFiles(DEM);
 await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:240000});
 await page.locator('#gpuBackend').evaluate((e,b)=>{e.value=b;e.dispatchEvent(new Event('change',{bubbles:true}));},backend);
 const seek=async t=>page.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
 const pose=()=>page.locator('#view3d').evaluate(e=>JSON.parse(e.dataset.cameraPose||'null'));
 async function at(t,expected){
  await seek(t);
  await page.waitForFunction(([t,id])=>{const e=document.querySelector('#view3d'),p=JSON.parse(e.dataset.cameraPose||'null');return Math.abs(+e.dataset.replayFrameTime-t)<.03&&p?.firstPersonPlayer===id&&p.renderedPlayers?.length>=1;},[t,expected],{timeout:60000});
  const p=await pose();assert(!p.renderedPlayers.includes(expected));assert(!p.xrayModels.includes(expected));assert(!p.actors.some(x=>x.slot===expected));
  assert.equal(await page.locator('.player.selected').getAttribute('data-slot'),String(expected));
  return p;
 }
 await seek(1351.5);
 await page.locator('.player[data-slot="1"]:not([disabled])').click();
 await page.locator('#view3').click();
 await at(1351.5,1);
 assert.equal(await page.locator('#view3d').getAttribute('data-backend'),backend);
 // The actual teammate is determined by timeline and packet ordering, not a hardcoded name.
 await seek(1352);
 await page.waitForFunction(()=>{const e=document.querySelector('#view3d'),p=JSON.parse(e.dataset.cameraPose||'null');return Math.abs(+e.dataset.replayFrameTime-1352)<.03&&p?.firstPersonPlayer>1&&p.renderedPlayers?.length>=1;},null,{timeout:60000});
 const after=await pose(),target=after.firstPersonPlayer;
 await at(1352,target);await at(1355,target);await at(1356,target);
 assert.notEqual(await page.locator('#observedName').textContent(),'HAHAMILOTEX');
 await page.screenshot({path:'/tmp/pov-follow-after-death-'+backend+'.png'});
 await at(1351.5,1); // seek reversal restores the originally selected player
 await page.close();

 // Synthetic typed native POV snapshot with distinct recorder, observer target,
 // and a second observer target. Exercise the exact production renderer
 // entry point on stock Train and check actual model submissions, not just labels.
 const render=await setup();
 await render.route(base.replace(/\/$/,'')+'/spectator-fixture',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await render.goto(base.replace(/\/$/,'')+'/spectator-fixture');
 const fixture=await render.evaluate(async({root,backend})=>{
  const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_train.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_train.wad').then(r=>r.arrayBuffer());
  const view=await api.createView(document.querySelector('#canvas'),'de_train',bsp,wad,null,manifest,backend,'main');
  const actor=(slot,origin,solid=3)=>({slot,origin,angles:[0,0,0],model:'guerilla',weapon:'models/p_ak47.mdl',solid,health:solid?100:0,team:'TERRORIST',sequence:0,frame:0});
  const a=actor(1,[-105,270,-188],0),b=actor(2,[-44,450,-188]),c=actor(3,[8,490,-188]);
  const entities=[{slot:40,owner:2,model:'models/p_ak47.mdl',origin:b.origin,angles:b.angles},{slot:41,owner:3,aiment:3,model:'models/p_ak47.mdl',origin:c.origin,angles:c.angles},{slot:42,owner:2,model:'models/w_ak47.mdl',origin:b.origin,angles:b.angles}];
  await view.loadModels([a,b,c,{viewModel:'models/v_ak47.mdl'}],entities,()=>true);
  const frame=(target,mode=4)=>{
   const p=target===2?b:c;
   const origin=[p.origin[0],p.origin[1],p.origin[2]+17],angles=[0,0,0];
   return {time:10+target,players:[a,b,c],entities,effects:[],replayXray:true,pov:{slot:1,viewEntity:1,cameraPlayer:mode===4?target:null,cameraPlayerSource:mode===4?'recordedObserverTarget':'recordedObserverCamera',observerMode:mode,observerTarget:target,origin,angles,gunOrigin:origin,health:0,intermission:false,viewModel:'models/v_ak47.mdl',viewModelIndex:1,weaponAnimation:0,weaponAnimationTime:10,fov:90}};
  };
  return {a:await view.render(frame(2),1,false),b:await view.render(frame(3),1,false),chase:await view.render(frame(2),2,true),roaming:await view.render(frame(2,3),1,false)};
 },{root,backend});
 for(const [result,target,attachment] of [[fixture.a,2,40],[fixture.b,3,41]]){
  assert.equal(result.camera.recorded,true);assert.equal(result.camera.firstPersonPlayer,target);
  assert(result.camera.renderedPlayers.includes(1));assert(result.camera.renderedPlayers.includes(target===2?3:2));assert(!result.camera.renderedPlayers.includes(target));
  assert(!result.camera.xrayModels.includes(target));assert(!result.camera.actors.some(x=>x.slot===target));
  assert.deepEqual(result.camera.hiddenAttachedWeapons,[attachment]);assert(result.animation);assert(result.camera.gunOrigin);
 }
 assert.equal(fixture.chase.camera.firstPersonPlayer,null);assert(fixture.chase.camera.renderedPlayers.includes(2));assert.deepEqual(fixture.chase.camera.hiddenAttachedWeapons,[]);
 assert.equal(fixture.roaming.camera.firstPersonPlayer,null);assert(fixture.roaming.camera.renderedPlayers.includes(2));assert.equal(fixture.roaming.animation,null);
 assert.deepEqual(errors,[]);
 console.log('PASS actual HLTV death/absence/rewind and synthetic native in-eye target switch, world model/weapon suppression, chase/roaming',backend,target);
}finally{await browser.close();}
