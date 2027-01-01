import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));await page.route("https://raw.githubusercontent.com/hlds-run/goldsrc-builds/**",r=>r.fulfill({status:404}));
 await page.goto(process.env.REPLAY_URL);await page.locator("#demo").setInputFiles(process.env.REPLAY_DEM);
 await page.waitForFunction(()=>!document.querySelector("#protocolToggle").disabled,null,{timeout:150000});
 await page.locator("#seek").evaluate(e=>{e.value=178.7;e.dispatchEvent(new Event("input",{bubbles:true}));});
 const cdp=await page.context().newCDPSession(page);
 const press=async(code,key,modifiers=0)=>{await cdp.send("Input.dispatchKeyEvent",{type:"rawKeyDown",code,key,modifiers});await cdp.send("Input.dispatchKeyEvent",{type:"keyUp",code,key,modifiers});};
 const xray=page.locator("#xrayToggle"),toast=page.locator("#shortcutToast");
 const initial=await xray.getAttribute("aria-pressed");
 await press("KeyX","ч");assert.notEqual(await xray.getAttribute("aria-pressed"),initial);
 await press("KeyX","x");assert.equal(await xray.getAttribute("data-mode"),"full");await press("KeyX","x");assert.equal(await xray.getAttribute("aria-pressed"),initial);
 await press("KeyE","у");assert.equal(await page.locator("#speed").inputValue(),"1.5");
 await press("KeyQ","й");assert.equal(await page.locator("#speed").inputValue(),"1");
 await press("Period","Ю",8);assert.equal(await page.locator("#speed").inputValue(),"1.5");
 await press("Comma","Б",8);assert.equal(await page.locator("#speed").inputValue(),"1");
 let before=Number(await page.locator("#seek").inputValue());await press("KeyJ","о");assert(Math.abs(Number(await page.locator("#seek").inputValue())-(before-15))<.2);
 await press("KeyL","д");assert(Math.abs(Number(await page.locator("#seek").inputValue())-before)<.2);
 await press("BracketLeft","х");assert.match(await toast.textContent(),/Previous round/);
 await press("BracketRight","ъ");assert.match(await toast.textContent(),/Next round/);
 await press("KeyH","р");assert.equal(await page.locator("#viewer").getAttribute("data-profile"),"clean");
 await press("KeyH","р");assert.equal(await page.locator("#viewer").getAttribute("data-profile"),"match");
 await press("KeyP","з");assert.match(await page.locator("#viewer").getAttribute("class"),/hide-player-keys/);await press("KeyP","з");
 await press("KeyB","и");assert.equal(await toast.textContent(),"Radar off");await press("KeyB","и");assert.equal(await toast.textContent(),"Radar on");
 await press("Slash",",",8);await page.locator("#shortcutHelp").waitFor();await press("Escape","Escape");assert(await page.locator("#shortcutHelp").isHidden());
 // Non-English input and OS/browser shortcuts do not activate playback.
 await page.evaluate(()=>{const input=document.createElement("textarea");input.id="testInput";document.body.append(input);input.focus();});
 await press("KeyX","ч");assert.equal(await xray.getAttribute("aria-pressed"),initial);
 await page.locator("#testInput").evaluate(e=>e.remove());await press("KeyX","ч",4);assert.equal(await xray.getAttribute("aria-pressed"),initial);
 await page.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyX",key:"Process",isComposing:true,bubbles:true})));assert.equal(await xray.getAttribute("aria-pressed"),initial);
 assert.deepEqual(errors,[]);
 console.log("PASS real browser Cyrillic key values with physical codes; X-ray, speed, seek, rounds, radar, profile, help, text/IME/modifier isolation");
}finally{await browser.close();}
