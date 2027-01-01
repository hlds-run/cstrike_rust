import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
const run=promisify(execFile),root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',assets=process.env.REPLAY_ASSETS;const manifest=JSON.parse(await fs.readFile(assets+'/manifest.json'));const pending=new Map();const getAsset=async key=>{if(!manifest.files[key]||! /^(models\/|gfx\/env\/|sprites\/|wads\/|maps\/)/.test(key))return null;const dest=path.join(assets,key);try{return await fs.readFile(dest)}catch{} if(!pending.has(key))pending.set(key,(async()=>{try{await fs.mkdir(path.dirname(dest),{recursive:true});await run('curl',['-fsSL','--max-time','35','--retry','1',root+key,'-o',dest]);const b=await fs.readFile(dest);assert.equal(b.length,manifest.files[key].bytes);return b;}catch{return null}})());return pending.get(key);};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const errors=[];
const observe=async p=>{
 await p.evaluate(async()=>{const {ReplayRadar}=await import('../../src/browser/radar/replay-radar.js'),original=ReplayRadar.prototype.draw;ReplayRadar.prototype.draw=function(c,...args){const result=original.call(this,c,...args);if(c.id==='canvas'){window.mapHits=this.playerHits.get(c);window.mapActors=args[0];window.mapTime=args[6];}return result;};});
};
const state=p=>p.locator('#canvas').evaluate(c=>({z:+c.dataset.mapZoom,center:JSON.parse(c.dataset.mapCenter),scale:+c.dataset.mapScale,follow:c.dataset.mapFollow==='true',slot:+c.dataset.mapFollowSlot,w:c.clientWidth,h:c.clientHeight,rasters:+c.dataset.staticRasters}));
const at=(s,x,y)=>[s.center[0]+(x-s.w/2)/s.scale,s.center[1]-(y-s.h/2)/s.scale];
const near=(a,b,tol=.03)=>a.forEach((v,i)=>assert(Math.abs(v-b[i])<tol,JSON.stringify({a,b})));
const seek=(p,t)=>p.locator('#seek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
const waitZoom=(p,z)=>p.waitForFunction(z=>Math.abs(+document.querySelector('#canvas').dataset.mapZoom-z)<.001,z);
async function open(p,demo,bsp){
 p.on('pageerror',e=>errors.push(e.message));await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?await fs.readFile(assets+'/manifest.json'):await getAsset(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});await p.goto(process.env.REPLAY_URL);await observe(p);
 await p.locator('#demo').setInputFiles(demo);await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:150000});
 if(bsp)await p.locator('#bsp').setInputFiles(bsp);
 await p.waitForFunction(()=>+document.querySelector('#canvas').dataset.staticVector>0&&window.mapHits?.players?.length>0,null,{timeout:120000});
}
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}});await open(p,process.env.REPLAY_HLTV);await seek(p,178.7);await p.waitForFunction(()=>Math.abs(window.mapTime-178.7)<.05);
 const original=await state(p),box=await p.locator('#canvas').boundingBox(),x=box.width*.64,y=box.height*.40;
 const anchor=at(original,x,y);
 await p.mouse.move(box.x+x,box.y+y);await p.mouse.wheel(0,-320);await p.waitForFunction(()=>+document.querySelector('#canvas').dataset.mapZoom>2);
 const zoom=await state(p);near(at(zoom,x,y),anchor,2/zoom.scale);assert.equal(zoom.follow,false);
 // Press and drag. The raster tile reuses its padded buffer; player hits
 // and map projection both move by the actual CSS-pixel drag delta.
 await p.mouse.down();await p.mouse.move(box.x+x+44,box.y+y-32,{steps:5});await p.mouse.up();
 await p.waitForFunction(a=>Math.abs(JSON.parse(document.querySelector('#canvas').dataset.mapCenter)[0]-a)>1,zoom.center[0]);const drag=await state(p);
 near(at(drag,x+44,y-32),anchor,2/drag.scale);
 assert.equal(drag.z,zoom.z);assert.equal(drag.rasters,zoom.rasters);
 await p.locator('[data-map-fit]').click();await waitZoom(p,1);near((await state(p)).center,original.center);
 // Click actual unobstructed actor; the existing selection path disables director.
 const mark=await p.evaluate(()=>{const h=window.mapHits,r=document.querySelector('#canvas').getBoundingClientRect();return h.players.map(a=>({slot:a.slot,x:r.x+a.x,y:r.y+a.y})).find(a=>document.elementFromPoint(a.x,a.y)?.id==='canvas');});
 assert(mark);await p.mouse.click(mark.x,mark.y);await p.locator('input[data-map-follow]').check();await p.waitForFunction(slot=>+document.querySelector('#canvas').dataset.mapFollowSlot===slot,mark.slot);
 let followed=await state(p);assert(followed.follow);assert.equal(followed.z,2);
 const actor=await p.evaluate(slot=>window.mapActors.find(a=>a.slot===slot).origin.slice(0,2),mark.slot);near(followed.center,actor);
 await seek(p,180.7);await p.waitForFunction(()=>Math.abs(window.mapTime-180.7)<.05);
 const moved=await state(p),actual=await p.evaluate(slot=>window.mapActors.find(a=>a.slot===slot)?.origin.slice(0,2),mark.slot);if(moved.slot===mark.slot)near(moved.center,actual);
 await p.screenshot({path:'/tmp/map-follow-desktop.png'});
 // Manual anchored zoom (including ctrl-wheel browser trackpad pinch)
 // releases follow; mini-radar/timeline wheel remain independent.
 await p.locator('#canvas').evaluate(c=>{const r=c.getBoundingClientRect();c.dispatchEvent(new WheelEvent('wheel',{clientX:r.x+r.width*.55,clientY:r.y+r.height*.45,deltaY:-100,ctrlKey:true,bubbles:true,cancelable:true}));});await p.waitForFunction(()=>document.querySelector('#canvas').dataset.mapFollow==='false');assert(!(await p.locator('input[data-map-follow]').isChecked()));
 const zoomed=await state(p);await p.locator('#timelineViewport').evaluate(c=>c.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,bubbles:true,cancelable:true})));assert.equal((await state(p)).z,zoomed.z);
 await p.locator('[data-map-fit]').click();await waitZoom(p,1);
 await p.evaluate(()=>{const c=document.querySelector('#canvas'),r=c.getBoundingClientRect();for(const [type,scale] of [['gesturestart',1],['gesturechange',1.5],['gestureend',1.5]]){const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{scale,clientX:r.x+r.width*.5,clientY:r.y+r.height*.5});c.dispatchEvent(e);}});await waitZoom(p,1.5);
 await p.locator('#fullscreen').click();await p.waitForFunction(()=>document.fullscreenElement||document.querySelector('#viewer').classList.contains('immersive'));await p.mouse.move(box.x+50,box.y+50);await p.locator('[data-map-fit]').waitFor();await p.locator('[data-map-fit]').click();await waitZoom(p,1);
 await p.locator('#fullscreen').click();await p.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('#viewer').classList.contains('immersive'));
 await p.locator('#demo').setInputFiles(process.env.REPLAY_KZ);await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled);assert.equal((await state(p)).z,1);assert(!(await p.locator('input[data-map-follow]').isChecked()));await p.close();
 console.log('PASS actual HLTV pointer-anchor wheel, left drag, cached vector tile, player click/follow, seek, trackpad wheel/Safari events, fullscreen, reset');
 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});await open(mobile,process.env.REPLAY_KZ,process.env.REPLAY_KZ_BSP);await seek(mobile,711.7);await mobile.waitForFunction(()=>Math.abs(window.mapTime-711.7)<.05);
 const b=await mobile.locator('#canvas').boundingBox(),mx=b.x+b.width*.5,my=b.y+b.height*.55,cdp=await mobile.context().newCDPSession(mobile);
 const pts=n=>[{x:mx-n,y:my,id:1},{x:mx+n,y:my,id:2}];await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pts(20)});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:pts(42)});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await mobile.waitForFunction(()=>+document.querySelector('#canvas').dataset.mapZoom>1.8);
 await mobile.locator('input[data-map-follow]').check();await mobile.waitForFunction(()=>+document.querySelector('#canvas').dataset.mapFollowSlot>0);await mobile.screenshot({path:'/tmp/map-follow-mobile.png'});
 assert(await mobile.locator('[data-map-fit]').isVisible());await mobile.locator('[data-map-fit]').tap();await waitZoom(mobile,1);assert(!(await mobile.locator('input[data-map-follow]').isChecked()));
 await mobile.close();assert.deepEqual(errors,[]);console.log('PASS real KZ POV, 390×844 DPR3 two-finger pinch and follow');
}finally{await browser.close();}
