import assert from 'node:assert/strict';import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const errors=[];const box=p=>p.boundingBox();const overlaps=(a,b)=>a&&b&&a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
async function load(file,viewport,touch=false){
 const p=await browser.newPage({viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1});p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://raw.githubusercontent.com/**',r=>r.abort());
 await p.goto(process.env.REPLAY_URL);await p.locator('#demo').setInputFiles(file);
 await p.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled,null,{timeout:150000});
 await p.locator('#view2').click();return p;
}
async function layout(p){
 const badge=p.locator('#demoMetaAnchor'),score=p.locator('.scoreline'),b=await box(badge),s=await box(score);assert(b&&s&&b.x>=s.x-.5&&b.x-s.x<35&&b.y>=s.y-.5&&b.y-s.y<40,'badge in scoreline left corner');
 for(const selector of ['.team.ct:visible','.team.t:visible','.stage:visible','.pov-header:visible','#radarBox:visible']){
  const el=p.locator(selector);if(await el.count())assert(!overlaps(b,await box(el)),selector+' overlaps badge '+JSON.stringify({b,other:await box(el)}));
 }
}
async function popup(p){
 const card=p.locator('#demoMetaPopup');await card.waitFor({state:'visible'});
 const b=await box(card);const v=p.viewportSize();assert(b&&b.x>=0&&b.x+b.width<=v.width+.5&&b.y+b.height<=v.height+.5,'popup out of viewport '+JSON.stringify({b,v}));
 const text=await card.innerText();assert(text.includes('5 / 48'));assert(text.includes('bytes'));assert(text.includes('Recorded frame rate (avg)'));assert(text.includes('Client FPS'));return text;
}
try{
 let p=await load(process.env.REPLAY_HLTV,{width:1440,height:900});await layout(p);assert.equal(await p.locator('[data-demo-type-badge]').innerText(),'HLTV');await p.locator('[data-demo-type-badge]').hover();let info=await popup(p);assert(info.includes('18,416,422 bytes'));assert(info.includes('28,17'));await p.screenshot({path:'/tmp/demo-meta-desktop.png'});await p.mouse.move(900,600);assert(await p.locator('#demoMetaPopup').isHidden());await p.locator('[data-demo-type-badge]').focus();await popup(p);await p.keyboard.press('Escape');assert(await p.locator('#demoMetaPopup').isHidden());await p.close();
 p=await load(process.env.REPLAY_POV,{width:390,height:844},true);await layout(p);assert.equal(await p.locator('[data-demo-type-badge]').innerText(),'POV');await p.locator('#demoMetaInfo').tap();await popup(p);await p.screenshot({path:'/tmp/demo-meta-mobile.png'});await p.locator('#demoMetaInfo').tap();assert(await p.locator('#demoMetaPopup').isHidden());assert(await p.locator('#povAnalysis').isHidden());await p.locator('[data-demo-type-badge]').tap();assert(await p.locator('#povAnalysis').isVisible());assert(await p.locator('#demoMetaPopup').isHidden());await p.close();
 p=await load(process.env.REPLAY_HLTV,{width:844,height:390},true);await p.locator('#fullscreen').click();await p.waitForTimeout(300);await layout(p);await p.locator('[data-demo-type-badge]').tap();await popup(p);await p.screenshot({path:'/tmp/demo-meta-landscape-fullscreen.png'});await p.close();
 assert.deepEqual(errors,[]);console.log('PASS actual HLTV/POV demo badge and metadata desktop, phone, fullscreen; no overlap, hover/focus/escape/tap and POV click preserved');
}finally{await browser.close();}
