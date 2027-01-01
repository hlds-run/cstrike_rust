import fs from "node:fs/promises";import assert from "node:assert/strict";import {chromium} from "playwright";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:process.env.CHROMIUM_FLAGS?.split(" ").filter(Boolean)||[]});
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route(root+"**",async r=>{const name=r.request().url().slice(root.length),body=await fs.readFile(process.env.REPLAY_ASSETS+"/"+name).catch(()=>null);return r.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:name==="manifest.json"?"application/json":"application/octet-stream"}:{status:404})});
 await page.addInitScript(()=>{window.replayMessages=[];const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...a){if(m.kind==="load")this.addEventListener("message",e=>{if(e.data.kind==="loaded")window.replayMessages.push(e.data.kind)});return post.call(this,m,...a);};});
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await page.waitForFunction(()=>window.replayMessages.includes("loaded")&&!document.querySelector("#protocolToggle").disabled,null,{timeout:180000});
 const seek=async(t,id,state)=>{await page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=t;e.dispatchEvent(new Event("input",{bubbles:true}));},t);await page.waitForFunction(({id,state})=>document.querySelector(id).dataset.bomb===state,{id,state},{timeout:20000});};
 await seek(1200,"#canvas","carried");
 await page.locator("#canvas").screenshot({path:"/tmp/fastcup-radar-carried.png"});
 await seek(1291.3,"#canvas","planted");
 const pulse=await page.locator("#canvas").getAttribute("data-bomb-pulse");
 await page.locator("#canvas").screenshot({path:"/tmp/fastcup-radar-planted.png"});
 await seek(1291.7,"#canvas","planted");
 await page.waitForFunction(p=>document.querySelector("#canvas").dataset.bombPulse!==p,pulse);
 await seek(1316.5,"#canvas","none");
 await seek(1291.3,"#canvas","planted");
 await page.locator("#view3").click();
 await page.waitForFunction(()=>document.querySelector("#radarCanvas").dataset.bomb==="planted",null,{timeout:90000});
 const mini=page.locator("#radarCanvas");await mini.screenshot({path:"/tmp/fastcup-radar-mini-planted.png"});
 await seek(1200,"#radarCanvas","carried");await mini.screenshot({path:"/tmp/fastcup-radar-mini-carried.png"});
 await page.locator("#xrayToggle").click();
 await page.waitForFunction(()=>Number(document.querySelector("#hudAim").dataset.xrayActors)>0,null,{timeout:30000});
 // Capture real text drawn by the app's overlay, using the assigned roster keys.
 await page.evaluate(()=>{window.xrayNames=[];const c=document.querySelector("#hudUnderlay").getContext("2d");const orig=c.fillText.bind(c);c.fillText=(label,...args)=>{if(/^\d · /.test(label))window.xrayNames.push(label);orig(label,...args)};});
 await seek(1200.1,"#radarCanvas","carried");
 await page.waitForFunction(()=>window.xrayNames.length>0,null,{timeout:30000});
 const labels=await page.evaluate(()=>window.xrayNames);console.log("Xray numbered labels",labels);
 assert(labels.every(x=>/^\d · /.test(x)));
 assert.deepEqual(errors,[]);console.log("PASS actual Fastcup radar carried/plant/pulse/defuse, 2D and compact 3D, numbered xray labels");
}finally{await browser.close();}
