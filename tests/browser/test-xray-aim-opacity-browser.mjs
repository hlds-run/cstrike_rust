import assert from "node:assert/strict";
import {chromium} from "playwright";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
try {
 for(const [w,h,dpr] of [[1280,720,1],[390,260,3],[844,390,3]]){
  const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:dpr,hasTouch:dpr>1});
  await page.goto(process.env.REPLAY_URL);
  const out=await page.evaluate(async({w,h,dpr})=>{
    const {drawXray,xrayAimFocusEnabled}=await import("../../src/browser/render/replay-overlays.js");
    const {drawClassicAim}=await import("../../src/browser/hud/replay-hud.js");
    const canvas=Object.assign(document.createElement("canvas"),{width:w*dpr,height:h*dpr});
    canvas.style.cssText=`position:fixed;inset:0;width:${w}px;height:${h}px;z-index:10000;`;document.body.append(canvas);
    const c=canvas.getContext("2d"),cx=w/2,cy=h/2;
    const actors={xrayModels:[7,8],actors:[{slot:7,min:[.45,.25],max:[.55,.65],occluded:false},{slot:8,min:[.8,.25],max:[.85,.65],occluded:true}]};
    const players=[{slot:7,name:"Aimed player",team:"TERRORIST",hotkey:"7"},{slot:8,name:"Far player",team:"CT",hotkey:"8"}];
    const area={left:(cx-12)*dpr,right:(cx+12)*dpr,top:(cy-12)*dpr,bottom:(cy+12)*dpr};
    const draw=safe=>{c.clearRect(0,0,canvas.width,canvas.height);drawXray(canvas,actors,players,true,safe);return c.getImageData(0,0,canvas.width,canvas.height).data};
    const baseline=draw(null),dimmed=draw(area),half=Math.floor(canvas.width*.65);
    let targetBefore=0,targetAfter=0,farBefore=0,farAfter=0,farAlphaChanged=0,farPremulMax=0;
    for(let i=0;i<baseline.length;i+=4){
      if((i/4)%canvas.width<half){targetBefore+=baseline[i+3];targetAfter+=dimmed[i+3];}
      else {farBefore+=baseline[i+3];farAfter+=dimmed[i+3];if(baseline[i+3]!==dimmed[i+3])farAlphaChanged++;for(let j=0;j<3;j++)farPremulMax=Math.max(farPremulMax,Math.abs(baseline[i+j]*baseline[i+3]-dimmed[i+j]*dimmed[i+3])/255);}
    }
    const awp={slot:1,solid:3,health:100,fov:90,weapon:"models/p_awp.mdl"};
    let scopeArea;
    drawClassicAim(canvas,awp,{width:canvas.width,height:canvas.height},1,[],false,"vector",null,false,safe=>{
      scopeArea=safe;drawXray(canvas,actors,players,true,safe,xrayAimFocusEnabled(awp));
    });
    const unscoped=c.getImageData(0,0,canvas.width,canvas.height).data;
    let unscopedTarget=0,unscopedFar=0;
    for(let i=0;i<unscoped.length;i+=4){if((i/4)%canvas.width<half)unscopedTarget+=unscoped[i+3];else unscopedFar+=unscoped[i+3];}
    return {ratio:targetAfter/targetBefore,targetBefore,targetAfter,farBefore,farAfter,farAlphaChanged,farPremulMax,names:canvas.dataset.xrayActors,ambient:c.globalAlpha,unscopedTarget,unscopedFar,scopeArea,aim:canvas.dataset.aim};
  },{w,h,dpr});
  assert(out.targetBefore>0&&out.targetAfter>0&&out.ratio>=.25&&out.ratio<.65,"target name is visibly dimmed, not hidden");
  assert.equal(out.scopeArea,null);assert.equal(out.aim,"none");assert(Math.abs(out.unscopedTarget-out.targetAfter)<=out.targetAfter*.01);assert(Math.abs(out.unscopedFar-out.farAfter)<=out.farAfter*.01);
  assert(out.farBefore>0);assert.equal(out.farBefore,out.farAfter);assert.equal(out.farAlphaChanged,0);assert(out.farPremulMax<=1,"Canvas premultiplication round-off only");assert.equal(out.names,"2");assert.equal(out.ambient,1);
  console.log("PASS actual name raster target/far",w,h,dpr,out);await page.close();
 }
}finally{await browser.close();}
