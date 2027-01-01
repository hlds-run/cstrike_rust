import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;assert.ok(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);const manifest=await fs.readFile(REPLAY_CATALOG),map=await fs.readFile(REPLAY_BSP),wad=await fs.readFile(REPLAY_WAD);
const gl=process.env.BACKEND==='webgl2';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const out=process.env.REPLAY_SCREENSHOTS||"/tmp";
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
 page.on('console',e=>{if(e.type()==='error'&&!e.text().includes('404'))console.log('CONSOLE',e.text())});
 await page.route('**/stock-assets/v1/**',async r=>{
  const p=new URL(r.request().url()).pathname.split('/stock-assets/v1/')[1];let b;
  if(p==='manifest.json')b=manifest;else if(p==='maps/de_dust2.bsp')b=map;else if(p==='maps/de_dust2.wad')b=wad;else if(p==='wads/decals.wad')b=await fs.readFile(REPLAY_ASSETS+'/'+p);
  else if(/^(gfx\/env\/des[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[pvw]_[a-z0-9_]+\.mdl|models\/(rshell|pshell|shell|shotgunshell)\.mdl|sprites\/[a-z0-9_]+\.spr|sound\/[a-z0-9_/.-]+\.wav)$/.test(p)){try{b=await fs.readFile(REPLAY_ASSETS+'/'+p)}catch{}}
  return r.fulfill(b?{body:b,headers:{'Access-Control-Allow-Origin':'*'},contentType:p==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
 await page.goto(process.env.REPLAY_URL||'http://127.0.0.1:8080/');
 await page.locator('#demo').setInputFiles(REPLAY_DEM);
 await page.getByText('Stock map loaded; exact historical revision not guaranteed.').waitFor({timeout:90000});

 await page.locator('#seek').evaluate(e=>{e.step='any';e.value='100';e.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#view3').click();
 await page.waitForFunction(()=>Number(document.querySelector('#view3d').dataset.renderedModels)>2,{},{timeout:60000});
 assert.equal(await page.locator('#gamma3d').inputValue(),'2.7');
 assert.equal(await page.locator('#brightness3d').inputValue(),'1.5');
 assert.equal(await page.locator('#shadowLift3d').inputValue(),'0.75');
 await page.locator('#hudUnderlay').evaluate(e=>e.style.visibility='hidden');
 let clear=0;
 for(const slot of [5,6,1,2,3,4,7,8,9,10]){
   const btn=page.locator('.player[data-slot="'+slot+'"]:not([disabled])');if(!await btn.count())continue;
   await btn.click();
   await page.waitForTimeout(300);
   const getPose=()=>page.locator('#view3d').getAttribute('data-camera-pose').then(JSON.parse);
   const off=await getPose();
   const visible=(off.actors||[]).filter(a=>!a.occluded&&a.max[0]-a.min[0]>.025&&a.max[1]-a.min[1]>.10);
   if(!visible.length)continue;
   const before=await page.locator('#canvas3d').screenshot();
   await page.keyboard.press('x');await page.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').xrayModels?.length>0);
   const on=await getPose(),after=await page.locator('#canvas3d').screenshot();
   const expected=on.actors.filter(a=>on.xrayModels.includes(a.slot));
   assert(expected.some(a=>!a.occluded),'visible name required');
   assert.equal(Number(await page.locator('#hudAim').getAttribute('data-xray-actors')),expected.length);

   const rows=visible.filter(a=>!(off.actors||[]).some(b=>b.slot!==a.slot&&b.occluded&&a.min[0]<b.max[0]&&a.max[0]>b.min[0]&&a.min[1]<b.max[1]&&a.max[1]>b.min[1]));
   const changed=await page.evaluate(async({before,after,rows})=>{
     async function read(b){const i=new Image();i.src='data:image/png;base64,'+b;await i.decode();const c=new OffscreenCanvas(i.width,i.height),ctx=c.getContext('2d');ctx.drawImage(i,0,0);return {w:i.width,h:i.height,data:ctx.getImageData(0,0,i.width,i.height).data};}
     const [a,b]=await Promise.all([read(before),read(after)]);
     return rows.map(r=>{let changed=0,all=0;for(let y=Math.max(0,Math.floor(r.min[1]*a.h));y<Math.min(a.h,Math.ceil(r.max[1]*a.h));y++)for(let x=Math.max(0,Math.floor(r.min[0]*a.w));x<Math.min(a.w,Math.ceil(r.max[0]*a.w));x++){const i=4*(y*a.w+x);changed+=Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>30;all++;}return {slot:r.slot,changed,all};});
   },{before:before.toString('base64'),after:after.toString('base64'),rows});
   console.log('spawn POV',slot,'visible',changed,'hidden',on.actors.filter(a=>a.occluded).map(a=>a.slot));
   for(const r of changed){assert(r.changed<=4,'visible actor received unwanted outline pixels: '+JSON.stringify(r));clear++;}
   if(clear>0){await fs.writeFile('/tmp/replay-xray-visible-spawn-'+(gl?'gl':'gpu')+'.png',after);}
   await page.keyboard.press('x');await page.waitForFunction(()=>JSON.parse(document.querySelector('#view3d').dataset.cameraPose||'{}').xrayModels?.length===0);
   if(clear>=2)break;
 }
 assert(clear>=1,'real spawn with unobstructed player required');
 assert.deepEqual(errors,[]);
 console.log('PASS visible spawn actor unchanged',gl?'gl':'gpu',clear);
}finally{await browser.close()}
