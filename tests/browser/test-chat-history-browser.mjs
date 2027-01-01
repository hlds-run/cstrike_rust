import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {chromium} from 'playwright';
import {initSync,Replay} from '../../src/browser/playback/pkg/cstrike_web.js';import {messageIndex,displayedAt} from '../../src/browser/hud/replay-messages.js';
const {REPLAY_HLTV,REPLAY_POV,REPLAY_URL,REPLAY_ASSETS,CHROMIUM,REPLAY_SCREENSHOTS='/tmp'}=process.env;assert(REPLAY_HLTV&&REPLAY_POV&&REPLAY_URL&&REPLAY_ASSETS&&CHROMIUM);
initSync({module:await fs.readFile(new URL('../../src/browser/playback/pkg/cstrike_web_bg.wasm',import.meta.url))});
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const seek=async(p,t)=>p.locator('#seek').evaluate((e,t)=>{e.step='any';e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}));},t);
const count=(p)=>p.locator('#chatHistory .chat-history-row').count(),data=p=>p.locator('#chatHistory').evaluate(e=>({...e.dataset}));
const errors=[];
try{
 for(const [type,file] of [['HLTV',REPLAY_HLTV],['POV',REPLAY_POV]]){
  const r=new Replay(await fs.readFile(file));while(!r.step(4096)){}const idx=messageIndex(JSON.parse(r.display_messages())),meta=JSON.parse(r.metadata());r.free();
  const after=idx.chat.filter(e=>e.time>=meta.playbackStart&&e.time<=meta.end-.2);assert(after.length>5);
  const event=after[Math.floor(after.length/3)],t=event.time+.1,expected=displayedAt(idx,t),past=idx.chat.filter(e=>e.time<=t).length;
  const p=await browser.newPage({viewport:{width:1440,height:900}});p.on('pageerror',e=>errors.push(e.message));
  await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=await fs.readFile(REPLAY_ASSETS+'/'+key).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
  await p.goto(REPLAY_URL);assert(await p.locator('#chatHistory').isHidden());assert(await p.locator('#chatHistoryToggle').isDisabled());await p.locator('#demo').setInputFiles(file);
  await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#chatHistoryToggle').disabled,null,{timeout:120000});
  await p.locator('#view2').click();await seek(p,t);
  await p.waitForFunction(()=>!document.querySelector('#recordedChat').hidden);
  assert((await p.locator('#recordedChat').textContent()).includes(expected.chat.at(-1).text));
  await p.locator('#recordedChat .recorded-chat-line').first().click();
  assert(await p.locator('#chatHistory').isVisible());assert(await p.locator('#recordedChat').isHidden());assert.equal(await p.locator('#chatHistoryToggle').getAttribute('aria-expanded'),'true');
  assert.equal(+(await data(p)).past,past);assert.equal(await count(p),Math.min(100,past));assert.equal(await p.locator('.chat-history-row[data-future="true"]').count(),0);
  await p.locator('#chatHistoryScope').selectOption('all');const all=await data(p);assert.equal(+all.total,idx.chat.length);assert.equal(+all.end,idx.chat.length);assert.equal(await count(p),Math.min(100,idx.chat.length));assert(await p.locator('.chat-history-row[data-future="true"]').count()>0);
  if(idx.chat.length>100){await p.locator('#chatHistoryOlder').click();const old=await data(p);assert.equal(+old.end,idx.chat.length-100);assert((await count(p))<=100);await p.locator('#chatHistoryNewer').click();assert.equal(+(await data(p)).end,idx.chat.length);}
  const row=p.locator('.chat-history-row [data-time]:not([disabled])').first(),jump=Number(await row.getAttribute('data-time'));await row.click();assert(Math.abs(Number(await p.locator('#seek').inputValue())-jump)<.15);assert(await p.locator('#chatHistory').isVisible());
  await p.locator('#chatHistoryScope').selectOption('past');assert.equal(await p.locator('.chat-history-row[data-future="true"]').count(),0);
  // A separately disabled transient overlay does not disable history.
  await p.locator('#chatMessagesToggle').evaluate(e=>{e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}));});await p.keyboard.press('Escape');assert(await p.locator('#chatHistory').isHidden());assert(await p.locator('#recordedChat').isHidden());await p.keyboard.press('y');assert(await p.locator('#chatHistory').isVisible());
  await p.locator('#chatHistoryList').focus();const oldTime=await p.locator('#seek').inputValue();await p.keyboard.press('ArrowDown');assert.equal(await p.locator('#seek').inputValue(),oldTime);
  // Text and bounded DOM, with hostile strings interpreted only as literal text.
  const safe=await p.evaluate(async()=>{const {createChatHistory,messageIndex}=await import('../../src/browser/hud/replay-messages.js'),panel=document.querySelector('#chatHistory').cloneNode(true),toggle=document.createElement('button');panel.hidden=true;let clicked=0;const h=createChatHistory(panel,toggle,{formatTime:String,onSeek:()=>clicked++});h.setIndex(messageIndex(Array.from({length:10000},(_,i)=>({time:i,kind:'chat',source:'SayText',format:i===9999?'<img src=x onerror=alert(1)>':'literal '+i}))));h.draw(10000);h.show(true);return {rows:panel.querySelectorAll('.chat-history-row').length,imgs:panel.querySelectorAll('img').length,literal:panel.querySelector('.chat-history-row:last-child .chat-history-text').textContent,clicked};});assert.deepEqual(safe,{rows:100,imgs:0,literal:'<img src=x onerror=alert(1)>',clicked:0});
  await p.locator('#chatHistoryScope').selectOption('all');await p.locator('#chatHistory').screenshot({path:`${REPLAY_SCREENSHOTS}/chat-${type}-desktop.png`});
  for(const [name,width,height] of [['portrait',390,844],['landscape',844,390]]){
   await p.setViewportSize({width,height});await p.locator('.field').scrollIntoViewIfNeeded();
   const box=await p.locator('#chatHistory').boundingBox(),field=await p.locator('.field').boundingBox(),scroll=await p.locator('#chatHistoryList').evaluate(e=>({h:e.clientHeight,total:e.scrollHeight}));assert(box.x>=field.x-1&&box.y>=field.y-1&&box.x+box.width<=field.x+field.width+1&&box.y+box.height<=field.y+field.height+1,JSON.stringify({name,box,field}));assert(scroll.h>22&&scroll.total>scroll.h);
   await p.locator('#chatHistory').screenshot({path:`${REPLAY_SCREENSHOTS}/chat-${type}-${name}.png`});
  }
  await p.locator('#chatHistoryClose').click();await p.setViewportSize({width:1280,height:800});
  await p.locator('#fullscreen').click();await p.locator('#chatHistoryToggle').click();assert(await p.locator('#chatHistory').isVisible());
  await p.waitForTimeout(2800);assert.notEqual(await p.locator('#viewer').getAttribute('data-controls-idle'),'true');await p.locator('#chatHistory').screenshot({path:`${REPLAY_SCREENSHOTS}/chat-${type}-fullscreen.png`});
  await p.keyboard.press('Escape');assert(await p.locator('#chatHistory').isHidden());assert(await p.locator('#viewer').evaluate(e=>document.fullscreenElement===e||e.classList.contains('immersive')));
  // Scrollable panel must not move the spectator camera or hijack time.
  if(type==='HLTV'){
   await p.locator('#fullscreen').click();await p.locator('#view3').click();
   await p.waitForFunction(()=>!!document.querySelector('#view3d').dataset.cameraPose,null,{timeout:120000});
   await p.locator('#freeCameraToggle').click();
   await p.waitForFunction(()=>document.querySelector('#viewer').dataset.freeCamera==='true');
   await p.locator('#chatHistoryToggle').click();
   await p.waitForFunction(()=>!document.querySelector('#chatHistory').hidden);
   const pose=()=>p.locator('#view3d').evaluate(e=>JSON.parse(e.dataset.cameraPose));
   const a=await pose();await p.locator('#chatHistoryList').focus();await p.keyboard.down('w');await p.waitForTimeout(140);await p.keyboard.up('w');const b=await pose();assert.deepEqual(a.origin,b.origin);
   await p.locator('#chatHistoryList').hover();await p.mouse.wheel(0,-300);assert.deepEqual((await pose()).angles,b.angles);
   await p.locator('#chatHistoryClose').click();assert(await p.locator('#chatHistory').isHidden());
   await p.locator('#canvas3d').click({position:{x:650,y:180}});await p.keyboard.down('w');await p.waitForTimeout(140);await p.keyboard.up('w');
   await p.waitForFunction(a=>JSON.stringify(JSON.parse(document.querySelector('#view3d').dataset.cameraPose).origin)!==JSON.stringify(a),b.origin);
  }
  await p.close();console.log('PASS',type,'recorded chat history',idx.chat.length,'up to',past,'bounded pages, click to seek, independent display, keyboard, mobile portrait/landscape, fullscreen, literal HTML');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
