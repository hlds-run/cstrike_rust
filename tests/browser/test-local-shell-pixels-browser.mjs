import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {examples} from '../../src/browser/playback/replay-examples.js';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';
const {REPLAY_CATALOG,REPLAY_ASSETS,REPLAY_URL,REPLAY_RELEASE}=process.env;assert(REPLAY_CATALOG&&REPLAY_ASSETS&&REPLAY_RELEASE);
const url=REPLAY_URL||'http://127.0.0.1:8782/',root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/',backend=process.env.BACKEND||'webgpu';
initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const decoder=new Replay(await fs.readFile('/tmp/replay-example-kz.dem'));while(!decoder.step(256)){}
const cues=JSON.parse(decoder.effect_events()).filter(e=>e.kind==='shell'&&e.source==='recordedLocalPrediction');
const assets=JSON.parse(decoder.effect_assets());
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(' ').filter(Boolean)||[]});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:830,height:530}});page.on('pageerror',e=>errors.push(e.message));
 await page.route(root+'**',async r=>{
  const name=r.request().url().slice(root.length),file=name==='manifest.json'?REPLAY_CATALOG:REPLAY_ASSETS+'/'+name;
  const body=await fs.readFile(file).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}:{status:404});
 });
 await page.route(examples[1].bsp.url,async r=>r.fulfill({body:await fs.readFile('/tmp/replay-example-kz.bsp'),headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/octet-stream'}));
 await page.goto(url);
 const sample=JSON.parse(decoder.frame(cues[0].time+.05));
 await page.evaluate(async({root,backend,release,bspUrl,assets,sample})=>{
   document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
   const api=await import('./releases/'+release+'/view3d.js'),manifest=await fetch(root+'manifest.json').then(r=>r.json());
   const bsp=await fetch(bspUrl).then(r=>r.arrayBuffer());
   const view=await api.createView(document.querySelector('#testCanvas'),'kz_ea_highblock',bsp,null,null,manifest,backend,'main');
   await view.loadModels([...sample.players,{viewModel:sample.pov.viewModel}],sample.entities,()=>true,assets);
   window.testShell=async({frame,enabled,match=true,chase=false})=>{
      const snapshot={...frame,matchMapCrc:match,effects:enabled?frame.effects:frame.effects.filter(e=>!(e.kind==='shell'&&e.source==='recordedLocalPrediction'))};
      return view.render(snapshot,1,chase);
   };
 },{root,backend,release:REPLAY_RELEASE,bspUrl:examples[1].bsp.url,assets,sample});
 let found=false;
 // Actual recorded frames only. Turn off only the reconstructed shell for the
 // A/B framebuffer; no synthetic shot, camera or movement is introduced.
 outer: for(const cue of [cues[0],cues[6],cues[7]])for(const age of [.025,.05,.08,.12,.17,.22]){
   const frame=JSON.parse(decoder.frame(cue.time+age));
   const off=await page.evaluate(a=>window.testShell({...a,enabled:false}),{frame});
   assert.deepEqual(off.camera.localShells,[]);
   const before=await page.locator('#testCanvas').screenshot();
   const on=await page.evaluate(a=>window.testShell({...a,enabled:true}),{frame});
   assert(on.camera.localShells.length>0);
   const after=await page.locator('#testCanvas').screenshot();
   if(before.equals(after))continue;
   const bad=await page.evaluate(a=>window.testShell({...a,enabled:true,match:false}),{frame});
   assert.deepEqual(bad.camera.localShells,[]);
   const offAgain=await page.evaluate(a=>window.testShell({...a,enabled:false}),{frame});
   assert.deepEqual(offAgain.camera.localShells,[]);assert.deepEqual(await page.locator('#testCanvas').screenshot(),before);
   const chase=await page.evaluate(a=>window.testShell({...a,enabled:true,chase:true}),{frame});
   assert.deepEqual(chase.camera.localShells,[]);
   await fs.writeFile('/tmp/replay-local-shell-before-'+backend+'.png',before);
   await fs.writeFile('/tmp/replay-local-shell-after-'+backend+'.png',after);
   console.log('PASS actual KZ local shell modifies rendered pixels',backend,cue.time,age,on.camera.localShells.length);
   found=true;break outer;
 }
 assert(found,'No actual shell appearance in tested recorded frames');assert.deepEqual(errors,[]);
}finally{decoder.free();await browser.close();}
