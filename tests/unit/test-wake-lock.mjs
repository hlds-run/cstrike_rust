import assert from "node:assert/strict";
import {ReplayWakeLock} from "../../src/browser/ui/replay-wake-lock.js";
const next=()=>new Promise(r=>setTimeout(r,0));
class Lock extends EventTarget{released=false;async release(){if(!this.released){this.released=true;this.dispatchEvent(new Event("release"));}}}
let visible=true,requests=[],statuses=[],resolveRequest;
const lock=new ReplayWakeLock({visible:()=>visible,request:type=>{assert.equal(type,"screen");return new Promise(r=>{const s=new Lock();requests.push(s);resolveRequest=()=>r(s);});},onStatus:s=>statuses.push(s)});
lock.setPlaying(true);assert.equal(requests.length,1);lock.sync();assert.equal(requests.length,1);
resolveRequest();await next();assert.equal(statuses.at(-1),"active");
lock.setPlaying(false);await next();assert(requests[0].released);
lock.setPlaying(true);lock.setPlaying(false);lock.setPlaying(true);resolveRequest();await next();assert(requests[1].released);assert.equal(requests.length,3);resolveRequest();await next();assert.equal(statuses.at(-1),"active");
visible=false;lock.sync();assert(requests[2].released);visible=true;lock.sync();resolveRequest();await next();assert.equal(statuses.at(-1),"active");
await requests[3].release();assert.equal(statuses.at(-1),"released");assert.equal(requests.length,4);lock.sync();resolveRequest();await next();assert.equal(statuses.at(-1),"active");
lock.setEnabled(false);assert(requests[4].released);lock.setPlaying(false);
const denied=new ReplayWakeLock({request:()=>Promise.reject(Error("denied")),onStatus:s=>statuses.push(s)});denied.setPlaying(true);await next();assert.equal(statuses.at(-1),"blocked");
const unsupported=new ReplayWakeLock({onStatus:s=>statuses.push(s)});unsupported.setPlaying(true);assert.equal(statuses.at(-1),"unsupported");
console.log("PASS wake lock lifecycle, pause/background/release, in-flight races, device denial and unsupported browser");
