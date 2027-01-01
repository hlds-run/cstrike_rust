import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const url=process.env.REPLAY_URL,assets=process.env.REPLAY_ASSETS;assert(url&&assets);
async function routeAssets(page){await page.route(root+"**",async route=>{const p=route.request().url().slice(root.length),body=await fs.readFile(assets+"/"+p).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:p==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});}
try{
 for(const [cssW,cssH,dpr] of [[1280,720,1],[390,260,3],[844,390,3]]){
  const page=await browser.newPage({viewport:{width:cssW,height:cssH+30},deviceScaleFactor:dpr,hasTouch:dpr>1});await routeAssets(page);await page.goto(url);
  const result=await page.evaluate(async({cssW,cssH,dpr,root})=>{
    const {drawClassicAim,loadScopeSprite}=await import("../../src/browser/hud/replay-hud.js");
    const {drawXray,drawFlash,drawGrenadeTrails,drawActionProgress}=await import("../../src/browser/render/replay-overlays.js");
    const canvas=document.createElement("canvas");canvas.id="aim-fixture";canvas.style.cssText=`position:fixed;inset:0;z-index:9999;width:${cssW}px;height:${cssH}px;background:#344850;`;document.body.append(canvas);
    const size={width:cssW*dpr,height:cssH*dpr},w=size.width,h=size.height,cx=Math.floor(w/2),cy=Math.floor(h/2),c=canvas.getContext("2d");
    const compact=cssW<=700||cssW<=1000&&cssH<=480,scale=compact?dpr:Math.max(1,w/1280),font=compact?(cssW<=700?9:10)*scale:Math.max(10,12*scale);
    const y=(cy+font*.7+3*scale)/h;
    const actors={xrayModels:[7,8],actors:[
      {slot:7,min:[.48,y],max:[.52,Math.min(1,y+.15)],occluded:true},
      {slot:8,min:[.7,.3],max:[.75,.6],occluded:false},
    ],grenadeTrails:[{owner:7,segments:[[[.25,.5],[.75,.5],1],[[.5,.25],[.5,.75],1]]}]};
    const players=[{slot:7,hotkey:"7",name:"wsd'",team:"TERRORIST"},{slot:8,hotkey:"8",name:"Visible teammate",team:"CT"}];
    const player={slot:1,health:100,solid:3,weapon:"models/p_ak47.mdl",fov:90,velocity:[0,0,0]};
    const labels=[],nativeText=c.fillText.bind(c);c.fillText=(label,x,y,maxWidth)=>{labels.push({label,x,y,font:c.font,width:Math.min(c.measureText(label).width,maxWidth)});nativeText(label,x,y,maxWidth);};
    let area=null,calls=0;
    const draw=(mode,p=player,style="vector",flash=0,visual=null,clean=false,flags=false)=>{
      labels.length=0;area=null;calls=0;
      const under=(safe)=>{calls++;area=safe;drawFlash(canvas,{slot:1,alpha:flash},p,false);drawGrenadeTrails(canvas,actors,{7:"TERRORIST"},true);drawXray(canvas,actors,players,true,safe);drawActionProgress(canvas,{fraction:.6});};
      drawClassicAim(canvas,p,size,1,[],clean,style,visual,flags,mode==="fixed"?under:undefined);
      if(mode==="legacy")drawXray(canvas,actors,players,true);
      return {data:c.getImageData(0,0,w,h).data,labels:labels.map(x=>({...x})),area,calls,aim:canvas.dataset.aim,scope:canvas.dataset.scopeSprite};
    };
    const exactMask=(ref,other,match,region=null)=>{let expected=0,changed=0;for(let i=0;i<ref.length;i+=4){const x=(i/4)%w,y=Math.floor(i/4/w);if(region&&!region(x,y)||!match(ref,i))continue;expected++;if(ref[i]!==other[i]||ref[i+1]!==other[i+1]||ref[i+2]!==other[i+2]||ref[i+3]!==other[i+3])changed++;}return {expected,changed};};
    const green=(a,i)=>a[i]===50&&a[i+1]===250&&a[i+2]===50&&a[i+3]===255;
    const ref=draw("reference"),legacy=draw("legacy");
    const legacyChanged=exactMask(ref.data,legacy.data,green);
    const legacyPng=canvas.toDataURL();
    const fixed=draw("fixed");
    const fixedChanged=exactMask(ref.data,fixed.data,green);
    const flash=draw("fixed",player,"vector",255);
    const flashChanged=exactMask(ref.data,flash.data,green),white=[...flash.data.slice(0,4)];
    const scopePlayer={...player,weapon:"models/p_awp.mdl",fov:20};
    const sr=draw("reference",scopePlayer),sl=draw("fixed",scopePlayer,"vector",255);
    const opticMask=exactMask(sr.data,sl.data,(a,i)=>a[i+3]===255&&(a[i]<20&&a[i+1]<20&&a[i+2]<20||a[i]>150&&a[i+1]<70&&a[i+2]<70),(x,y)=>Math.abs(x-cx)<18*dpr&&Math.abs(y-cy)<18*dpr);
    const manifest=await fetch(root+"manifest.json").then(r=>r.json()).catch(()=>null);
    const stockAvailable=await loadScopeSprite(manifest),stock=stockAvailable?(()=>{const base=draw("reference",scopePlayer,"stock"),top=draw("fixed",scopePlayer,"stock",255);return {scope:top.scope,...exactMask(base.data,top.data,(a,i)=>a[i+3]===255,(x,y)=>Math.hypot(x-cx,y-cy)<h*.35)};})():null;
    const nvgRef=draw("reference",player,"vector",0,{nightVision:true}),nvg=draw("fixed",player,"vector",255,{nightVision:true});
    const nvgMask=exactMask(nvgRef.data,nvg.data,(a,i)=>a[i]===250&&a[i+1]===50&&a[i+2]===50&&a[i+3]===255);
    const noAim=draw("fixed",player,"vector",0,{flags:64},false,true);
    const clean=draw("fixed",player,"vector",0,null,true);
    draw("fixed");
    return {legacyChanged,fixedChanged,flashChanged,white,opticMask,stock,nvgMask,noAim:{calls:noAim.calls,aim:noAim.aim,area:noAim.area},clean:{calls:clean.calls,aim:clean.aim,area:clean.area},fixed:{calls:fixed.calls,labels:fixed.labels,area:fixed.area},legacyLabels:legacy.labels,legacyPng,font,scale,w,h};
  },{cssW,cssH,dpr,root});
  assert(result.fixedChanged.expected>0);assert(result.legacyChanged.changed>0,"legacy layers must cover aim in fixture");
  for(const name of ["fixedChanged","flashChanged","opticMask","nvgMask"])assert.equal(result[name].changed,0,name+": aiming marks must be last");
  assert.deepEqual(result.white,[255,255,255,255]);assert.equal(result.fixed.calls,1);assert.equal(result.fixed.labels.length,2);
  assert(result.fixed.labels[0].y!==result.legacyLabels[0].y,"near-center Xray label moved");
  const one=result.fixed.labels[0],box=result.fixed.area,pad=3*result.scale;
  assert(one.y+pad<=box.top+1e-5||one.y-result.font-pad>=box.bottom-1e-5||one.x+one.width/2+pad<=box.left||one.x-one.width/2-pad>=box.right);
  assert.deepEqual(result.noAim,{calls:1,aim:"none",area:null});assert.deepEqual(result.clean,{calls:1,aim:"none",area:null});
  if(result.stock){assert.equal(result.stock.scope,"stock");assert(result.stock.expected>0);assert.equal(result.stock.changed,0,"stock optic opaque marks must be last");}
  await fs.writeFile(`/tmp/aim-legacy-${cssW}x${cssH}-dpr${dpr}.png`,Buffer.from(result.legacyPng.split(",")[1],"base64"));
  await page.locator("#aim-fixture").screenshot({path:`/tmp/aim-fixed-${cssW}x${cssH}-dpr${dpr}.png`});
  delete result.legacyPng;console.log("PASS fixture",cssW,cssH,dpr,result.legacyChanged,result.fixedChanged,result.opticMask,result.stock);await page.close();
 }
 // Actual original Dust II replay through the public entry point and renderer.
 for(const [width,height,dpr] of [[1440,900,1],[390,844,3]]){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,hasTouch:dpr>1});await routeAssets(page);const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(url);await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
  await page.waitForFunction(()=>document.querySelector("#mapname").textContent==="de_dust2"&&!document.querySelector("#view3").disabled,null,{timeout:90000});
  const seek=t=>page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);
  await seek(100);await page.locator('.player[data-slot="7"]').click();await page.locator("#view3").click();
  await page.waitForFunction(()=>document.querySelector("#hudAim").dataset.aim==="crosshair"&&document.querySelector("#view3d").dataset.cameraPose,null,{timeout:90000});
  await page.keyboard.press("x");await page.waitForFunction(()=>Number(document.querySelector("#hudAim").dataset.xrayActors)>0,null,{timeout:30000});
  const green=await page.locator("#hudAim").evaluate(c=>{const a=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<a.length;i+=4)if(a[i]===50&&a[i+1]===250&&a[i+2]===50&&a[i+3]===255)n++;return n});
  assert(green>0);
  await page.locator(".field").screenshot({path:`/tmp/aim-real-crosshair-${width}-dpr${dpr}.png`});
  await seek(179.1);await page.locator('.player[data-slot="5"]').click();await page.waitForFunction(()=>document.querySelector("#hudAim").dataset.aim==="scope"&&document.querySelector("#hudAim").dataset.scopeSprite==="vector",null,{timeout:90000});
  const red=await page.locator("#hudAim").evaluate(c=>{const x=Math.floor(c.width/2),y=Math.floor(c.height/2);return [...c.getContext("2d").getImageData(x,y,1,1).data]});
  assert(red[0]>100&&red[0]>red[1]*3,"scope red dot remains on top");
  await page.locator(".field").screenshot({path:`/tmp/aim-real-scope-${width}-dpr${dpr}.png`});
  assert.deepEqual(errors,[]);console.log("PASS actual Dust II renderer",width,height,dpr,"green pixels",green,"scope center",red);await page.close();
 }
}finally{await browser.close();}
