import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const root="https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on("pageerror",e=>errors.push(String(e.message)));
 await page.route(root+"**",async route=>{const name=route.request().url().slice(root.length),body=await fs.readFile("/tmp/radio-assets/"+name).catch(()=>null);return route.fulfill(body?{body,headers:{"Access-Control-Allow-Origin":"*"},contentType:name==="manifest.json"?"application/json":"application/octet-stream"}:{status:404});});
 await page.goto(process.env.REPLAY_URL??"http://127.0.0.1:8809/");
 await page.locator("#demo").setInputFiles("/tmp/dust-radio.dem");
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:100000});
 await page.locator("#view2").click();
 const seek=async time=>page.locator("#seek").evaluate((e,t)=>{e.step="any";e.value=String(t);e.dispatchEvent(new Event("input",{bubbles:true}));},time);
 await seek(114.9);
 const hs=page.locator("#feed .kill").filter({hasText:"Na\x60Vi Zeus"});
 await hs.waitFor({timeout:20000});const icon=hs.locator(".headshot");
 await page.waitForFunction(()=>[...document.querySelectorAll("#feed .headshot use")].some(el=>el.getAttribute("href")?.endsWith("#kill-headshot")&&el.getBBox().width>0),null,{timeout:10000});
 assert((await icon.locator("use").getAttribute("href")).endsWith("#kill-headshot"));
 assert.equal(await hs.locator(".death-weapon").getAttribute("title"),"Headshot");
 await hs.screenshot({path:"/tmp/killfeed-headshot-icon.png"});
 await seek(134.5);const non=page.locator("#feed .kill").filter({hasText:"Na\x60Vi Edward"});await non.waitFor({timeout:20000});
 assert.equal(await non.locator(".headshot").count(),0,"non-headshot must not receive the icon");
 assert.deepEqual(errors,[]);console.log("PASS genuine pinned Valve headshot symbol rendered on actual DeathMsg, absent on non-headshot");
}finally{await browser.close();}
