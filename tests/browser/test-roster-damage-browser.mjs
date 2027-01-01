import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
const catalog=await fs.readFile(process.env.REPLAY_CATALOG);
try{
 for(const [label,width,height,reducedMotion] of [["desktop",1280,800,"no-preference"],["phone",390,844,"no-preference"],["reduced",844,390,"reduce"]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion,deviceScaleFactor:label==="desktop"?1:3});
  const errors=[];page.on("pageerror",e=>errors.push(String(e.message)));
  await page.addInitScript(()=>{
    window.hpTrail=[];
    window.healthEvents=[];
    const h=Object.getOwnPropertyDescriptor(Worker.prototype,"onmessage");
    Object.defineProperty(Worker.prototype,"onmessage",{...h,set(fn){h.set.call(this,e=>{if(e.data.kind==="loaded")window.healthEvents=e.data.events.filter(x=>x.kind==="health"||x.kind==="team"||x.kind==="roundOutcome");fn.call(this,e);});}});
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(frames,timing){if(this.classList.contains("damage-trail")){
      const card=this.parentElement;hpTrail.push({slot:card.dataset.slot,team:card.parentElement.id,hp:card.children[2].textContent,frames,timing,at:performance.now(),time:Number(document.querySelector("#seek").value)});
    }return animate.call(this,frames,timing);};
  });
  await page.route("**/stock-assets/v1/**",async r=>{
   const f=new URL(r.request().url()).pathname.split("/stock-assets/v1/")[1];let b;
   if(f==="manifest.json")b=catalog;else if(!f.includes("..")&&!f.startsWith("sound/"))try{b=await fs.readFile(process.env.REPLAY_ASSETS+"/"+f)}catch{}
   return r.fulfill(b?{body:b,headers:{"Access-Control-Allow-Origin":"*"},contentType:f==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});
  });
  await page.goto(process.env.REPLAY_URL);
  await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
  await page.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
  await page.waitForFunction(()=>healthEvents.length>0,{}, {timeout:60000});
  const targets=await page.evaluate(()=>{
    let health={},teams={},loss=[];
    for(const e of healthEvents){
      if(e.kind==="team")teams[e.slot]=e.team;
      if(e.kind==="health"){if(e.slot===0){health={};continue;}const old=health[e.slot];if(old!==undefined&&e.health<old&&e.health>0&&e.time>60)loss.push({...e,old,team:teams[e.slot]});health[e.slot]=e.health;}
    }
    return [loss.find(e=>e.team==="CT"),loss.find(e=>e.team==="TERRORIST")].filter(Boolean);
  });
  assert(targets.length>0);
  await page.locator("#soundToggle").evaluate(e=>{if(e.getAttribute("aria-pressed")==="true")e.click()});
  const seek=async t=>{await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},t);await page.waitForTimeout(500);};
  const get=()=>page.evaluate(()=>({trails:hpTrail.slice(),active:document.querySelectorAll(".damage-trail").length,animations:[...document.querySelectorAll(".damage-trail")].flatMap(e=>e.getAnimations()).length}));
  for(const target of targets){await seek(target.time-.65);const initial=await get();
  assert(initial.active>0,"real roster cards");
  // Forward/backward discontinuous seeks never produce the damage animation.
  await seek(target.time+.2);await seek(target.time-.65);assert.equal((await get()).trails.length,initial.trails.length);
  await page.locator("#play").click();await page.waitForTimeout(1800);await page.locator("#play").click();await page.waitForTimeout(550);
  const end=await get();
  if(reducedMotion==="reduce")assert.equal(end.trails.length,0);
  else{
   assert(end.trails.length>initial.trails.length, "recorded damage animates during uninterrupted play");
   for(const a of end.trails.slice(initial.trails.length)){
     const x=v=>Number(v.transform.slice(7,-1));
     assert(x(a.frames[0])>x(a.frames.at(-1)));
     assert(Math.abs(x(a.frames.at(-1))*100-Number(a.hp))<.001,"immediate numeric health");
   }
  }
  assert.equal(end.animations,0,"trail settles without ongoing animation");
  console.log(JSON.stringify({label,target,anims:end.trails.length-initial.trails.length,trails:end.trails.slice(initial.trails.length,initial.trails.length+3),cards:end.active}));
  }
  assert.deepEqual(errors,[]);await page.close();
 }
}finally{await browser.close();}
