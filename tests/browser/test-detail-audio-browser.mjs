import fs from 'node:fs/promises';import {chromium} from 'playwright';import assert from 'node:assert/strict';
const cases=JSON.parse(await fs.readFile(new URL('../recordings/test-detail-audio-fixtures.json',import.meta.url),'utf8')),root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/tmp/radio-chrome/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
 const p=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{window.__peak=0;window.__detailStarts=[];const C=window.AudioContext;const orig=C.prototype.createGain;C.prototype.createGain=function(){const g=orig.call(this),connect=g.connect,ctx=this;g.connect=function(dest,...args){if(dest===ctx.destination){const meter=ctx.createAnalyser();meter.fftSize=2048;connect.call(g,meter);const buf=new Float32Array(2048);setInterval(()=>{meter.getFloatTimeDomainData(buf);for(const x of buf)window.__peak=Math.max(window.__peak,Math.abs(x))},10)}return connect.call(g,dest,...args)};return g;}});
 await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=await fs.readFile('/tmp/sfx-quality-assets/'+key).catch(()=>fs.readFile('/tmp/radio-assets/'+key).catch(()=>null));return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key.endsWith('.json')?'application/json':'application/octet-stream'}:{status:404})});
 await p.goto(process.env.REPLAY_URL??'http://127.0.0.1:8793/');
 await p.evaluate(async()=>{const {ReplayAudio,isDetailEffect}=await import('../../src/browser/audio/replay-audio.js');const old=ReplayAudio.prototype.play;ReplayAudio.prototype.play=function(e,key,sample,due,speed,epoch,resume){const before=new Set(this.voices);const result=old.call(this,e,key,sample,due,speed,epoch,resume);if(isDetailEffect(e.path)){const v=[...this.voices].find(v=>!before.has(v));if(v)window.__detailStarts.push({path:e.path,time:e.time,entity:e.entity,rate:v.source.playbackRate.value,duration:sample.buffer.duration,sampleRate:sample.buffer.sampleRate,left:v.left.gain.value,right:v.right.gain.value,profile:this.profile,listener:this.listener?.slot});}return result;}});
 await p.locator('#demo').setInputFiles('/tmp/dust-radio.dem');
 await p.waitForFunction(()=>document.querySelector('#mapname').textContent==='de_dust2'&&document.querySelectorAll('.player').length>0&&!document.querySelector('#protocolToggle').disabled,null,{timeout:120000});
 for(const c of cases){
  await p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},c.event.time-.4);
  await p.locator('.player[data-slot="'+c.slot+'"]').click();await p.waitForTimeout(600);
  await p.locator('#play').click();
  await p.waitForFunction(e=>window.__detailStarts.some(x=>x.path===e.path&&Math.abs(x.time-e.time)<1e-5&&x.entity===e.entity),c.event,{timeout:20000});
  const hit=await p.evaluate(e=>window.__detailStarts.find(x=>x.path===e.path&&Math.abs(x.time-e.time)<1e-5&&x.entity===e.entity),c.event);
  assert.equal(hit.listener,c.slot);assert.equal(hit.profile,'enhanced');assert(hit.left>0||hit.right>0);assert(Math.abs(hit.rate-c.event.pitch/100)<1e-7);
  console.log(c.kind,hit);await p.locator('#play').click();
 }
 const peak=await p.evaluate(()=>window.__peak);assert(peak>0&&peak<=.9951);assert.deepEqual(errors,[]);console.log('PASS actual Dust2 demo application playback, recorded step/spray/slash, decoded device PCM, peak',peak);
}finally{await browser.close()}
