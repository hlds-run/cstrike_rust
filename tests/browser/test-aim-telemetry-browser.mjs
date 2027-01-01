import {chromium} from "playwright";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.dirname(fileURLToPath(import.meta.url));
const server=createServer(async(req,res)=>{
  const files={"/replay-aim-telemetry.js":"text/javascript","/replay-aim-history.js":"text/javascript","/replay-time.js":"text/javascript","/replay-aim-telemetry.css":"text/css"};
  if(req.url==="/"){res.writeHead(200,{"content-type":"text/html"});res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/replay-aim-telemetry.css"><div id="viewer"><div id="settings"></div><div id="dock" style="max-width:320px"></div></div>');return;}
  if(files[req.url]){res.writeHead(200,{"content-type":files[req.url]});res.end(await fs.readFile(path.join(root,req.url.slice(1))));return;}
  res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox"]});
try{
 for(const viewport of [{width:1280,height:800},{width:390,height:844},{width:568,height:320}]){
  const page=await browser.newPage({viewport});
  const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.evaluate(async()=>{
    const {createAimTelemetry}=await import("/replay-aim-telemetry.js");
    window.seekTimes=[];window.switches=[];
    window.telemetry=createAimTelemetry(document.getElementById("settings"),{panelRoot:document.getElementById("dock"),onEnable:v=>switches.push(v),onSeek:t=>seekTimes.push(t)});
    const camera=window.testCamera={firstPersonPlayer:1,recorded:false,angles:[0,80,0],fov:90};
    const model={slot:1,uid:10,origin:[0,0,0],angles:[350,12,0]};
    const frame=window.testFrame={time:2,players:[{...model,solid:1}],roster:[{slot:1,userId:10}],aimHistory:{slot:1,rows:[{time:1.75,model:{...model,angles:[350,10,0]}},{time:1.85,model:{...model,angles:[350,11,0]}},{time:1.95,model}]}};
    window.refresh=()=>telemetry.update(frame,camera,1,{hltv:true});
    refresh();
  });
  assert.equal(await page.locator("#aimTelemetryPanel").isVisible(),false);
  await page.locator("#aimTelemetryToggle").check();await page.evaluate(()=>refresh());
  assert.equal(await page.locator("#aimTelemetryPanel").isVisible(),true);
  assert.equal(await page.locator("#aimTelemetrySource").textContent(),"HLTV · Model pose");
  assert.equal(await page.locator("#aimTelemetryPanel").getAttribute("data-samples"),"3");
  assert.equal(await page.locator(".aim-telemetry-dots").count(),3);
  assert.equal(await page.locator("#aimTelemetryPanel").evaluate(e=>e.parentElement.id),"dock");
  await page.locator("#aimTelemetrySample").focus();await page.keyboard.press("Home");
  await page.locator("#aimTelemetrySeek").click();assert.deepEqual(await page.evaluate(()=>seekTimes),[1.75]);
  await page.evaluate(()=>telemetry.setActive(false));
  assert.equal(await page.locator("#aimTelemetryPanel").isVisible(),false);
  assert.equal(await page.locator("#aimTelemetryToggle").isChecked(),true);
  await page.evaluate(()=>{telemetry.setActive(true);refresh();});
  assert.equal(await page.locator("#aimTelemetryPanel").isVisible(),true);
  await page.getByRole("button",{name:"Hide aim telemetry"}).click();
  assert.equal(await page.locator("#aimTelemetryPanel").isVisible(),false);
  assert.deepEqual(await page.evaluate(()=>switches),[true,false,true,false]);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("PASS standalone aim dock, explicit profile activation, sample slider and seek, desktop/mobile sizes");
}finally{await browser.close();await new Promise(r=>server.close(r));}
