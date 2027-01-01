import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--enable-unsafe-webgpu","--enable-features=Vulkan","--use-vulkan=swiftshader","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const poses=JSON.parse(await fs.readFile(process.env.REPLAY_CAMERA_FIXTURES??new URL("../recordings/test-sky-depth-pvs-fixtures.json",import.meta.url),"utf8")).filter((p,i,a)=>a.findIndex(q=>Math.hypot(...q.pos.map((v,j)=>v-p.pos[j]))<24&&Math.abs(q.ang[1]-p.ang[1])<10)===i).slice(0,8);
const results=[];
try{
 for(const backend of ["webgpu","webgl2"])for(const type of ["base","new"]){
  const page=await browser.newPage({viewport:{width:960,height:540}}),errors=[];page.on("pageerror",e=>errors.push(String(e.message)));
  await page.route(root+"**",async route=>{
   const name=route.request().url().slice(root.length);
   const p=name==="manifest.json"?"/tmp/radio-assets/manifest.json":name.startsWith("maps/")?"/tmp/radio-assets/"+name:/^gfx\/env\/des(rt|bk|lf|ft|up|dn)\.tga$/.test(name)?"/tmp/sky-render-fix/assets/"+name:null;
   const body=p?await fs.readFile(p).catch(()=>null):null;
   return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await page.goto((process.env.REPLAY_COMPARE_URL??"http://127.0.0.1:8798/")+type+"/");
  await page.evaluate(async({root,backend})=>{
   document.body.innerHTML='<canvas id="testCanvas" width="960" height="540" style="width:960px;height:540px;position:fixed;top:0;left:0"></canvas>';
   const api=await import("../../src/browser/render/view3d.js"), manifest=await fetch(root+"manifest.json").then(r=>r.json());
   const bsp=await fetch(root+"maps/de_dust2.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_dust2.wad").then(r=>r.arrayBuffer());
   const view=await api.createView(document.querySelector("#testCanvas"),"de_dust2",bsp,wad,"des",manifest,backend,"main");
   window.drawPose=async p=>{view.gamma(2.7,1.5);view.shadowLift(.75);return view.render({time:p.t,players:[],entities:[],lighting:{zmax:p.zmax},directorCamera:{origin:p.pos,angles:p.ang,fov:90}},0,true);};
  },{root,backend});
  for(let i=0;i<poses.length;i++){
   await page.evaluate(p=>window.drawPose(p),poses[i]);await page.waitForTimeout(100);
   const path=(process.env.REPLAY_SCREENSHOT_DIR??"/tmp/sky-render-fix/")+backend+"-"+type+"-"+i+".png";
   await page.locator("#testCanvas").screenshot({path});
  }
  assert.deepEqual(errors,[]);
  console.log(backend,type,poses.length);results.push({backend,type,poses:poses.length,errors});
  await page.close();
 }
}finally{await browser.close();}
await fs.writeFile((process.env.REPLAY_SCREENSHOT_DIR??"/tmp/sky-render-fix/")+"browser-results.json",JSON.stringify(results));
