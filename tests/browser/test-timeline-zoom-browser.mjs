import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:(process.env.CHROMIUM_FLAGS||"").split(" ").filter(Boolean)});
const base=process.env.REPLAY_URL||"http://127.0.0.1:8782/";
const layout=page=>page.evaluate(()=>{
 const v=document.querySelector("#timelineViewport"),c=document.querySelector("#timelineContent"),r=document.querySelector("#seek");
 return {scale:+v.dataset.zoom,w:v.clientWidth,scroll:v.scrollLeft,scrollWidth:v.scrollWidth,content:c.getBoundingClientRect().width,time:+r.value,min:+r.min,max:+r.max,docWidth:document.documentElement.scrollWidth,viewport:innerWidth};
});
const fraction=(s,x)=>(s.scroll+x)/s.content;
const close=(a,b,tol)=>assert(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));
try{
 for(const [w,h,dpr] of [[1440,900,1],[390,844,3],[844,390,3]]){
  const page=await browser.newPage({viewport:{width:w,height:h},hasTouch:w<1000,isMobile:w<1000,deviceScaleFactor:dpr});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(new URL("?example=navi-fx-dust2&paused=1",base).href);
  await page.waitForFunction(()=>document.querySelectorAll(".timeline-round").length>20&&document.querySelector("#seek").max>1000);
  const el=page.locator("#timelineViewport");await el.scrollIntoViewIfNeeded();
  const box=await el.boundingBox(),x=box.width*.64,initial=await layout(page);
  assert.equal(initial.scale,1);
  if(w>=1000){await page.mouse.move(box.x+x,box.y+Math.min(8,box.height/2));await page.mouse.wheel(0,-550);}else await el.dispatchEvent("wheel",{deltaY:-550,deltaX:0,clientX:box.x+x,bubbles:true,cancelable:true});
  await page.waitForFunction(()=>+document.querySelector("#timelineViewport").dataset.zoom>2);
  const z=await layout(page);close(fraction(initial,x),fraction(z,x),.003);assert.equal(z.time,initial.time);assert(z.scrollWidth>z.w*2);
  assert(z.docWidth<=z.viewport+1);
  // Chromium trackpad pinch is a ctrl+wheel. Safari gesture events also
  // preserve the same cursor anchor; exercise each event path.
  await el.dispatchEvent("wheel",{ctrlKey:true,deltaY:-110,deltaX:0,clientX:box.x+x,bubbles:true,cancelable:true});
  const pinch=await layout(page);assert(pinch.scale>z.scale);close(fraction(pinch,x),fraction(z,x),.004);assert.equal(pinch.time,z.time);
  await el.evaluate((v,clientX)=>{
   for(const [type,scale] of [["gesturestart",1],["gesturechange",1.3],["gestureend",1.3]]){
    const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{scale,clientX});v.dispatchEvent(e);
   }
  },box.x+x);
  const gesture=await layout(page);assert(gesture.scale>pinch.scale);close(fraction(gesture,x),fraction(pinch,x),.004);
  await el.dispatchEvent("wheel",{deltaX:70,deltaY:1,bubbles:true,cancelable:true,clientX:box.x+x});
  const pan=await layout(page);close(pan.scroll,gesture.scroll+70,2);assert.equal(pan.time,initial.time);
  // Use native range within visible window; its absolute min/max never change.
  assert.equal(pan.min,initial.min);assert.equal(pan.max,initial.max);
  await el.scrollIntoViewIfNeeded();
  const slider=await page.locator("#seek").boundingBox(),vbox=await el.boundingBox();
  const px=vbox.x+vbox.width*.45,py=slider.y+slider.height/2;
  console.log("seek geometry",w,{slider,vbox,px,py,hit:await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.id,[px,py])});
  if(w>=1000)await page.mouse.click(px,py);else await page.touchscreen.tap(px,py);
  await page.waitForTimeout(100);
  const sought=await layout(page);
  const expected=initial.min+fraction(pan,vbox.width*.45)*(initial.max-initial.min);
  close(sought.time,expected,Math.max(3,(initial.max-initial.min)/pan.content*16));
  await page.locator("#timelineZoomReset").click();let reset=await layout(page);assert.equal(reset.scale,1);assert.equal(reset.scroll,0);
  if(w>=1000){await el.focus();await page.keyboard.press("+");assert((await layout(page)).scale>1);
  await page.keyboard.press("0");assert.equal((await layout(page)).scale,1);}
  assert.equal(await page.locator(".bomb-marker").count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS zoom anchor, wheel, ctrl-wheel, Safari gesture event, pan, exact clock, native seek, reset",w,h,dpr);
  await page.close();
 }
}finally{await browser.close();}
