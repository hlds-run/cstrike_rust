import {chromium} from "playwright";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {initSync,Replay} from "../../src/browser/playback/pkg/cstrike_web.js";
const {REPLAY_DEM,REPLAY_CATALOG,REPLAY_BSP,REPLAY_WAD,REPLAY_ASSETS}=process.env;assert(REPLAY_DEM&&REPLAY_CATALOG&&REPLAY_BSP&&REPLAY_WAD&&REPLAY_ASSETS);
function logoWad(){
  const side=32,n=side*side,levels=[n,n/4,n/16,n/64],start=40;
  const lump=Buffer.alloc(start+levels.reduce((a,b)=>a+b,0)+2+768);
  lump.write("TEST_LOGO",0,"ascii");lump.writeUInt32LE(side,16);lump.writeUInt32LE(side,20);
  let offset=start;
  for(let i=0;i<4;i++){lump.writeUInt32LE(offset,24+i*4);for(let p=0;p<levels[i];p++)lump[offset+p]=p%7<3?220:70;offset+=levels[i];}
  lump.writeUInt16LE(256,offset);lump[offset+2+765]=17;lump[offset+2+766]=240;lump[offset+2+767]=75;
  const padded=Buffer.concat([lump,Buffer.alloc((4-lump.length%4)%4)]);
  const wad=Buffer.alloc(12+padded.length+32);wad.write("WAD3");wad.writeUInt32LE(1,4);wad.writeUInt32LE(12+padded.length,8);padded.copy(wad,12);
  const info=12+padded.length;wad.writeUInt32LE(12,info);wad.writeUInt32LE(padded.length,info+4);wad.writeUInt32LE(padded.length,info+8);wad[info+12]=0x40;wad.write("TEST_LOGO",info+16);
  return wad;
}
function hpak(wad,hash){
  const dir=12+wad.length,buf=Buffer.alloc(dir+4+144);
  buf.write("HPAK");buf.writeUInt32LE(1,4);buf.writeUInt32LE(dir,8);wad.copy(buf,12);buf.writeUInt32LE(1,dir);
  const at=dir+4;buf.write("tempdecal.wad",at);buf.writeUInt32LE(3,at+64);buf.writeUInt32LE(wad.length,at+72);buf[at+76]=4;hash.copy(buf,at+77);buf.writeUInt32LE(12,at+136);buf.writeUInt32LE(wad.length,at+140);
  return buf;
}
const logo=logoWad(),digest=createHash("md5").update(logo).digest(),hex=digest.toString("hex"),archive=hpak(logo,digest);
initSync({module:await fs.readFile(new URL("../../src/browser/playback/pkg/cstrike_web_bg.wasm",import.meta.url))});
const decoder=new Replay(await fs.readFile(REPLAY_DEM));while(!decoder.step(256)){}
const inventory=JSON.parse(decoder.spray_inventory());assert(inventory.count>0);
const event=JSON.parse(decoder.effect_events()).find(e=>e.kind==="spray"&&e.entity===0);
assert(event&&event.origin&&event.player);
const frame=JSON.parse(decoder.frame(event.time+.1));
const backend=process.env.BACKEND||"webgpu";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
try{
  const page=await browser.newPage({viewport:{width:830,height:530}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route(root+"**",async route=>{
    const name=route.request().url().slice(root.length);
    const file=name==="manifest.json"?REPLAY_CATALOG:name==="maps/de_dust2.bsp"?REPLAY_BSP:name==="maps/de_dust2.wad"?REPLAY_WAD:name==="wads/decals.wad"?REPLAY_ASSETS+"/"+name:null;
    return route.fulfill(file?{body:await fs.readFile(file),headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await page.goto(process.env.REPLAY_URL||"http://127.0.0.1:8768/");
  await page.evaluate(async({root,backend})=>{
    document.body.innerHTML='<canvas id="testCanvas" width="800" height="500" style="width:800px;height:500px;position:fixed;top:0;left:0"></canvas>';
    const api=await import("../../src/browser/render/view3d.js"),manifest=await fetch(root+"manifest.json").then(r=>r.json());
    const bsp=await fetch(root+"maps/de_dust2.bsp").then(r=>r.arrayBuffer()),wad=await fetch(root+"maps/de_dust2.wad").then(r=>r.arrayBuffer());
    const view=await api.createView(document.querySelector("#testCanvas"),"de_dust2",bsp,wad,null,manifest,backend,"main");
    await view.loadModels([],[],()=>true);
    window.testSpray=async({event,frame,yaw,match=true})=>{
      const a=yaw*Math.PI/180,org=event.origin,d=60,cam=[org[0]-Math.cos(a)*d,org[1]-Math.sin(a)*d,org[2]+32],pitch=Math.atan2(32,d)*180/Math.PI;
      const p={slot:1,origin:cam,angles:[pitch,yaw,0],solid:2,health:100,fov:90};
      const snapshot={time:frame.time,players:[p],pov:p,lighting:frame.lighting,entities:[],effects:[],decals:[event],estimatedDecals:[],matchMapCrc:match,replayBob:false};
      return view.render(snapshot,1,false);
    };
    window.addLogo=(slot,bytes)=>view.importSprayWad(slot,new Uint8Array(bytes).buffer);
    window.removeLogo=slot=>view.removeSprayWad(slot);
    window.addArchive=(bytes,hashes)=>view.importSprayArchive(new Uint8Array(bytes).buffer,hashes);
  },{root,backend});
  // Real recorded spray placement; manually supplied *synthetic test logo*
  // is deliberately marked unverified, never mistaken for original logo.
  const info=await page.evaluate(({slot,logo})=>window.addLogo(slot,logo),{slot:event.player,logo:[...logo]});
  assert.equal(info.hash,hex);assert.equal(info.width,32);
  let found=false;
  for(const yaw of [0,45,90,135,180,225,270,315]){
    const args={event,frame,yaw};
    const manual=await page.evaluate(a=>window.testSpray(a),args);
    assert.equal(manual.camera.sprays.manual,1);
    const after=await page.locator("#testCanvas").screenshot();
    await page.evaluate(slot=>window.removeLogo(slot),event.player);
    const stock=await page.evaluate(a=>window.testSpray(a),args);
    assert.equal(stock.camera.sprays.manual,0);
    const before=await page.locator("#testCanvas").screenshot();
    await page.evaluate(({slot,logo})=>window.addLogo(slot,logo),{slot:event.player,logo:[...logo]});
    if(before.equals(after))continue;
    await fs.writeFile("/tmp/replay-manual-spray-"+backend+".png",after);
    found=true;break;
  }
  assert(found,"manual logo must alter visible framebuffer");
  await page.evaluate(slot=>window.removeLogo(slot),event.player);
  // Synthetic digest metadata verifies exact match behavior separately: the
  // real HLTV fixture has no recorded custom digest.
  const wrongHash=Buffer.alloc(16,123),wrongArchive=hpak(logo,wrongHash);
  const bad=await page.evaluate(({bytes,hashes})=>window.addArchive(bytes,hashes),{bytes:[...wrongArchive],hashes:[wrongHash.toString("hex")]});
  assert.equal(bad.matched,0);
  const unrelated=await page.evaluate(({bytes,hashes})=>window.addArchive(bytes,hashes),{bytes:[...archive],hashes:[wrongHash.toString("hex")]});
  assert.equal(unrelated.matched,0);
  const valid=await page.evaluate(({bytes,hashes})=>window.addArchive(bytes,hashes),{bytes:[...archive],hashes:[hex]});
  assert.equal(valid.matched,1);
  const verified=await page.evaluate(a=>window.testSpray(a),{frame,event:{...event,name:null,customHash:hex},yaw:0});
  assert.equal(verified.camera.sprays.verified,1);assert.equal(verified.camera.sprays.manual,0);
  const missing=await page.evaluate(a=>window.testSpray(a),{frame,event:{...event,name:null,customHash:wrongHash.toString("hex")},yaw:0});
  assert.equal(missing.camera.sprays.missing,1);
  assert.deepEqual(errors,[]);
  // Exercise the real app and worker transport, not just the raw renderer.
  const ui=await browser.newPage({viewport:{width:1440,height:900}});
  const uiErrors=[];ui.on("pageerror",e=>uiErrors.push(e.message));
  await ui.route(root+"**",async route=>{
    const name=route.request().url().slice(root.length);
    let file=name==="manifest.json"?REPLAY_CATALOG:name==="maps/de_dust2.bsp"?REPLAY_BSP:name==="maps/de_dust2.wad"?REPLAY_WAD:
      /^(gfx\/env\/des[a-z]{2}\.tga|models\/player\/[a-z0-9]+\/[a-z0-9]+\.mdl|models\/[a-z0-9_]+\.mdl|sprites\/[a-z0-9_]+\.spr|wads\/decals\.wad|sound\/[a-z0-9_/.-]+\.wav)$/.test(name)?REPLAY_ASSETS+"/"+name:null;
    const body=file?await fs.readFile(file).catch(()=>null):null;
    return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:"application/octet-stream"}:{status:404});
  });
  await ui.goto(process.env.REPLAY_URL||"http://127.0.0.1:8768/");
  await ui.locator("#demo").setInputFiles(REPLAY_DEM);
  await ui.getByText("Stock map loaded; exact historical revision not guaranteed.").waitFor({timeout:90000});
  await ui.locator("#seek").fill("120");
  await ui.locator("#view3").click();
  await ui.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").estimatedDecalPolygons>0,null,{timeout:60000});
  await ui.locator("#observerSettings summary").click();
  await ui.locator("#bulletMarks").selectOption("recorded");
  await ui.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").estimatedDecalPolygons===0);
  await ui.locator("#bulletMarks").selectOption("estimated");
  await ui.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").estimatedDecalPolygons>0);
  await ui.locator("#localResourcesToggle").click();
  await ui.locator("#sprayPlayer").selectOption(String(event.player));
  await ui.locator("#sprayWad").setInputFiles({name:"tempdecal.wad",mimeType:"application/octet-stream",buffer:logo});
  await ui.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").sprays?.manual>0,null,{timeout:60000});
  assert.match(await ui.locator("#sprayStatus").innerText(),/not verified/);
  await ui.setViewportSize({width:390,height:844});
  await ui.locator("#sprayClear").scrollIntoViewIfNeeded();
  await ui.screenshot({path:"/tmp/replay-spray-controls-"+backend+".png"});
  await ui.locator("#sprayClear").click();
  await ui.waitForFunction(()=>JSON.parse(document.querySelector("#view3d").dataset.cameraPose||"{}").sprays?.manual===0);
  assert.deepEqual(uiErrors,[]);
  console.log("PASS actual viewer worker: estimated marks switch, local WAD assignment, mobile controls, removal",backend);
  console.log("PASS real spray position + synthetic unverified WAD; digest-checked synthetic HPAK ignores unrelated/corrupt resource",backend,inventory);
}finally{await browser.close();decoder.free();}
