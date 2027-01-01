import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const {REPLAY_URL,REPLAY_ASSETS,REPLAY_FIXTURES,CHROMIUM,REPLAY_SCREENSHOTS='/tmp'}=process.env;assert(REPLAY_URL&&REPLAY_ASSETS&&REPLAY_FIXTURES&&CHROMIUM);
const browser=await chromium.launch({executablePath:CHROMIUM,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';const manifest=await fs.readFile(REPLAY_ASSETS+'/manifest.json');
async function read(p){try{return await fs.readFile(REPLAY_ASSETS+'/'+p)}catch{}if(process.env.EXTRA_ASSETS)try{return await fs.readFile(process.env.EXTRA_ASSETS+'/'+p)}catch{}return null;}
try{
 for(const row of [{file:'dust.dem',map:'de_dust2',count:2,method:'bspBrush',time:133},{file:'train.dem',map:'de_train',count:3,method:'bspBrush',time:1301},{file:'nuke.dem',map:'de_nuke',count:20,method:'stockSpawnRadiusProjection',time:194}]){
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route(root+'**',async r=>{const key=r.request().url().slice(root.length),body=key==='manifest.json'?manifest:await read(key);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key==='manifest.json'?'application/json':'application/octet-stream'}:{status:404})});
  await page.goto(REPLAY_URL);await page.locator('#demo').setInputFiles(REPLAY_FIXTURES+'/'+row.file);
  await page.waitForFunction(()=>!document.querySelector('#protocolToggle').disabled&&!document.querySelector('#view3').disabled,null,{timeout:240000});
  await page.locator('#view2').click();await page.locator('#seek').fill(String(row.time));
  const waitCanvas=async id=>page.waitForFunction(({id,count,method})=>{const d=document.querySelector(id)?.dataset;return d&&+d.buyZones===count&&d.buyZoneMethod===method&&['relief','vectorOutline'].includes(d.buyZoneClip);},{id,...row},{timeout:90000});
  await waitCanvas('#canvas');await page.locator('#canvas').screenshot({path:`${REPLAY_SCREENSHOTS}/buy-${row.map}-overview.png`});
  assert.match(await page.locator('#canvas').getAttribute('data-buy-zone-legend'),row.method==='bspBrush'?/map BSP/:/projected 200u spawn radius/);
  const layerCheck=await page.evaluate(async()=>{
    const {BuyZoneLayer}=await import('../../src/browser/radar/replay-buy-zones.js'),layer=new BuyZoneLayer(),cv=new OffscreenCanvas(120,100),c=cv.getContext('2d'),mask=new Path2D();mask.rect(0,0,35,100);mask.rect(65,0,55,100);
    const data={method:'bspBrush',areas:[{team:'CT',source:'func_buyzone',model:1,footprint:[[[10,15],[100,15],[100,85],[10,85]]]},{team:'T',source:'func_buyzone',model:2,footprint:[[[70,20],[105,20],[105,75],[70,75]]]}]};
    const n=layer.draw(c,p=>[p[0],p[1]],data,120,100,true,mask),rgba=(x,y)=>[...c.getImageData(x,y,1,1).data];return {n,gap:rgba(50,45),inside:rgba(25,45),outside:rgba(1,2),overlap:rgba(80,45)};
  });assert.equal(layerCheck.n,2);assert.equal(layerCheck.gap[3],0,'technical gap must stay transparent');assert.equal(layerCheck.outside[3],0);assert(layerCheck.inside[3]>15&&layerCheck.inside[3]<45&&layerCheck.inside[2]>layerCheck.inside[0]);
  await page.locator('#view3').click();await page.waitForFunction(()=>+document.querySelector('#view3d').dataset.replayFrameTime>=0,null,{timeout:120000});await page.locator('#radarSize').evaluate(e=>{e.value='large';e.dispatchEvent(new Event('change',{bubbles:true}))});await waitCanvas('#radarCanvas');await page.locator('#radarCanvas').screenshot({path:`${REPLAY_SCREENSHOTS}/buy-${row.map}-radar.png`});
  await page.setViewportSize({width:390,height:844});await page.locator('#radarSize').evaluate(e=>{e.value='small';e.dispatchEvent(new Event('change',{bubbles:true}))});await waitCanvas('#radarCanvas');await page.locator('#radarCanvas').screenshot({path:`${REPLAY_SCREENSHOTS}/buy-${row.map}-mobile.png`});
  assert.deepEqual(errors,[]);console.log('PASS actual viewer',row.map,row.method,row.count,'overview/full radar/compact mobile, alpha + clipping',layerCheck);await page.close();
 }
}finally{await browser.close()}
