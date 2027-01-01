import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {DirectorTimeline} from '../../src/browser/playback/replay-director.js';
const backend=process.env.BACKEND||'webgpu',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',base=process.env.REPLAY_URL||'http://127.0.0.1:8781/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
try{
 const page=await browser.newPage({viewport:{width:830,height:530}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route(base.replace(/\/$/,'')+'/director-test',r=>r.fulfill({body:'<!doctype html><canvas id="canvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>',contentType:'text/html'}));
 await page.route(root+'**',async r=>{const name=r.request().url().slice(root.length),file=name==='manifest.json'?process.env.REPLAY_CATALOG:name==='maps/de_dust2.bsp'?process.env.REPLAY_BSP:name==='maps/de_dust2.wad'?process.env.REPLAY_WAD:process.env.REPLAY_ASSETS+'/'+name;const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});});
 await page.goto(base.replace(/\/$/,'')+'/director-test');
 await page.evaluate(async({root,backend})=>{
   const api=await import('../../src/browser/render/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json()),bsp=await fetch(root+'maps/de_dust2.bsp').then(r=>r.arrayBuffer()),wad=await fetch(root+'maps/de_dust2.wad').then(r=>r.arrayBuffer());
   const view=await api.createView(document.querySelector('#canvas'),'de_dust2',bsp,wad,null,manifest,backend,'main');
   window.drawCut=(camera,time)=>view.render({time,players:[],entities:[],effects:[],directorCamera:camera},0,true);
 },{root,backend});
 // Synthetic typed command data for camera-only coverage. The historical
 // HLTV fixture has EVENT/STATUS/TIMESCALE but no camera/waypoint commands.
 const d=new DirectorTimeline([{time:0,kind:"CAMERA",origin:[-735,-800,164],angles:[0,0,0],fov:90,targetOrFlags:0},
  {time:2,kind:"WAYPOINTS",points:[{offset:0,origin:[-735,-800,164],angles:[0,0,0],fov:90,flags:0},{offset:4,origin:[-635,-770,184],angles:[12,90,0],fov:70,flags:0}]}]);
 const a=d.cameraAt(1),b=d.cameraAt(4);
 const p=await page.evaluate(a=>window.drawCut(a,1),a);
 assert.deepEqual(p.camera.origin,a.origin);assert.deepEqual(p.camera.angles,a.angles);assert.equal(p.camera.fov,a.fov);assert.equal(p.camera.directorSource,a.source);assert.equal(p.camera.gunOrigin,null);assert.equal(p.camera.bob,0);
 const before=await page.locator('#canvas').screenshot();
 const q=await page.evaluate(b=>window.drawCut(b,4),b);
 assert.deepEqual(q.camera.origin,b.origin);assert.deepEqual(q.camera.angles,b.angles);assert.equal(q.camera.fov,b.fov);assert.equal(q.camera.directorSource,b.source);assert.deepEqual(q.camera.punch,[0,0,0]);
 const after=await page.locator('#canvas').screenshot();assert.notDeepEqual(before,after);
 assert.deepEqual(errors,[]);console.log('PASS synthetic typed director camera/waypoint renderer',backend,p.camera.origin,q.camera.origin);
}finally{await browser.close()}
