import {chromium} from 'playwright';import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const u='https://ia601002.us.archive.org/view_archive.php?archive=/7/items/officialf0rest-it-is-time-to-play-cs1.6-HLTV-demos/match8981956/8981956_8923620-2209162010-de_nuke.7z&file=8981956_8923620-2209162010-de_nuke.dem';
const root='https://raw.githubusercontent.com/hlds-run/goldsrc-builds/web-assets-v1/stock-assets/v1/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/tmp/radio-chrome/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try {
 const p=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 // Test only: serve the verified full archive member locally at /f0rest-fixture.dem.
 // Keep the production pinned size/hash check intact.
 await p.addInitScript(exact=>{const original=window.fetch.bind(window);window.fetch=(input,init)=>typeof input==="string"&&input===exact?original("/f0rest-fixture.dem",init):original(input,init)},u);

 await p.route(root+'**',async r=>{const key=r.request().url().slice(root.length),local=key.startsWith('maps/de_nuke.')?'/tmp/nuke-example/'+key.split('/').pop():'/tmp/radio-assets/'+key;const body=await fs.readFile(local).catch(()=>null);return r.fulfill(body?{body,headers:{'Access-Control-Allow-Origin':'*'},contentType:key.endsWith('.json')?'application/json':'application/octet-stream'}:{status:404})});
 await p.goto(process.env.REPLAY_URL??'http://127.0.0.1:8791/');assert.equal(await p.locator('.example-open').count(),14);await p.locator('#examplesFilter').fill('f0rest');assert.equal(await p.locator('.example-card:visible').count(),1);await p.locator('[data-example="f0rest-nuke-2022"]').click();
 await p.waitForFunction(()=>document.querySelector('#mapname').textContent==='de_nuke'&&document.querySelector('#view3d').dataset.cameraPose&&document.querySelector('#view3d').dataset.backend,null,{timeout:150000});
 await p.keyboard.press('Space'); const result=await p.evaluate(()=>({status:document.querySelector('#status').textContent,view:{...document.querySelector('#view3d').dataset},body:document.body.innerText.slice(0,3000)}));
 console.log(result);assert(result.status.includes('CRC matches'));assert.equal(result.view.backend,'webgpu');assert(result.body.includes('f0rest'));assert.deepEqual(errors,[]);await p.screenshot({path:'/tmp/f0rest-nuke-browser.png'});console.log('PASS browser catalog discovery and actual example click, test-only local stream of exact archive bytes, stock BSP CRC, HLTV observed f0rest, WebGPU');
}finally{await browser.close()}
