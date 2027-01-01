import {chromium} from 'playwright';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
const {REPLAY_BSP,REPLAY_TRAIN_BSP,REPLAY_DEM,REPLAY_URL='http://127.0.0.1:8080/',CHROMIUM,REPLAY_SCREENSHOTS='/tmp'}=process.env;assert.ok(REPLAY_BSP&&REPLAY_TRAIN_BSP&&REPLAY_DEM);
const fixtures={dust:await fs.readFile(REPLAY_BSP),train:await fs.readFile(REPLAY_TRAIN_BSP),demo:await fs.readFile(REPLAY_DEM)};
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1020,height:780},deviceScaleFactor:2});
 await page.route('**/__vector-fixture/*',r=>r.fulfill({body:fixtures[new URL(r.request().url()).pathname.split('/').pop()]}));
 await page.route('**/__vector-test',r=>r.fulfill({contentType:'text/html',body:`<!DOCTYPE html><canvas style="width:1000px;height:760px"></canvas><script type=module>
 import init,{map_geometry,map_geometry_with_samples,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {ReplayRadar} from '../../src/browser/radar/replay-radar.js';import {overviewDetails} from '../../src/browser/radar/replay-overview-details.js';await init();window.test=async name=>{
 const bytes=new Uint8Array(await(await fetch('__vector-fixture/'+name)).arrayBuffer());let seeds=[],crc=0;
 if(name==='dust'){const r=new Replay(new Uint8Array(await(await fetch('__vector-fixture/demo')).arrayBuffer()));while(!r.step(256)){};seeds=JSON.parse(r.overview_seeds());crc=JSON.parse(r.metadata()).mapCrc;r.free();}
 const g=JSON.parse(map_geometry_with_samples(bytes,JSON.stringify(seeds),crc)),details=overviewDetails(bytes);const radar=new ReplayRadar();radar.setMap(g.polygons,g.sites,g.landmarks,g.playable,[],details);const c=document.querySelector('canvas'),ctx=c.getContext('2d');
 const near=(p)=>[[-24,0],[24,0],[0,0],[0,24],[0,-24]].some(([x,y])=>ctx.isPointInPath(radar.vector.outline,p[0]+x,p[1]+y));
 const coverage=seeds.length?seeds.filter(near).length/seeds.length:null,technical=name==='dust'?[[-457,3513],[-2478,2100],[-696,2873],[-2108,-1086]].map(near):[];
 function profile(compact){const times=[];for(let i=0;i<60;i++){let t=performance.now();radar.draw(c,[],null,compact,null,[],[],i/60);ctx.getImageData(0,0,1,1);times.push(performance.now()-t);}return {median:times.slice(1).sort((a,b)=>a-b)[29],first:times[0],rasters:radar.rasters};}
 const full=profile(false);c.style.width='280px';c.style.height='280px';const mini=profile(true);const alpha=ctx.getImageData(0,0,1,1).data[3];c.style.width='1000px';c.style.height='760px';radar.draw(c,[],null,false);
 return {coverage,technical,full,mini,alpha,bands:radar.vector.bands.length,faces:radar.vector.count,details:details.length,ladders:details.filter(d=>d.kind==='ladder').length,obstacles:details.filter(d=>d.kind==='obstacle').length,brushes:radar.vector.brushes.length};};</script>`}));
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(new URL('__vector-test',REPLAY_URL).href);await page.waitForFunction(()=>window.test);
 for(const name of ['dust','train']){const result=await page.evaluate(name=>window.test(name),name);console.log(name,result);assert.ok(result.bands>2&&result.faces>100&&result.details>0&&result.obstacles>0);assert.equal(result.alpha,0);assert.ok(result.full.rasters===1&&result.mini.rasters===2);if(name==='dust'){assert.ok(result.coverage>.95);assert.deepEqual(result.technical,[false,false,false,false]);}else assert.ok(result.ladders>10);await page.locator('canvas').screenshot({path:`${REPLAY_SCREENSHOTS}/vector-${name}.png`});}assert.deepEqual(errors,[]);
}finally{await browser.close()}
