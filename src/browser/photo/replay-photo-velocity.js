// Speed is a function of recorded demo time, not output frame number.
// Integrating 1 / speed gives exact output duration for linear/hold ramps.
export const VELOCITY_MIN=.125,VELOCITY_MAX=8;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function velocityTrack(start,end,base,keys=[]){
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!Number.isFinite(base)||base<VELOCITY_MIN||base>VELOCITY_MAX||keys.length>128)throw Error("Invalid velocity envelope.");
 const sorted=keys.map(k=>{
  if(!Number.isFinite(k.time)||!Number.isFinite(k.speed)||k.speed<VELOCITY_MIN||k.speed>VELOCITY_MAX)throw Error("Invalid velocity key.");
  return {time:k.time,speed:k.speed,ease:["hold","smooth"].includes(k.ease)?k.ease:"linear"};
 }).sort((a,b)=>a.time-b.time);
 if(sorted.some((k,i)=>i&&k.time-sorted[i-1].time<1e-6))throw Error("Velocity keys must use distinct times.");
 // Outside the keyed range, hold the nearest speed. Explicit boundary keys
 // are optional, and trimming a clip does not alter its envelope.
 const speedAt=t=>{
  if(!sorted.length)return base;
  if(t<=sorted[0].time)return sorted[0].speed;
  for(let i=1;i<sorted.length;i++){const a=sorted[i-1],b=sorted[i];if(t<b.time){const u=(t-a.time)/(b.time-a.time);return a.ease==="hold"?a.speed:a.speed+(b.speed-a.speed)*(a.ease==="smooth"?u*u*(3-2*u):u);}}
  return sorted.at(-1).speed;
 };
 const cuts=[start,...sorted.filter(k=>k.time>start&&k.time<end).map(k=>k.time),end];
 const segments=[];let duration=0;
 for(let i=1;i<cuts.length;i++){
  const a=cuts[i-1],b=cuts[i],s0=speedAt(a);
  const preceding=sorted.findLast(k=>k.time<=a),s1=preceding?.ease==="hold"?s0:speedAt(b);
  const slope=(s1-s0)/(b-a);
  let integral=null;
  if(preceding?.ease==="smooth"){
   // Fixed Simpson cells yield a deterministic monotonic inverse. No
   // integrator state depends on playback/export throughput.
   const cells=128,dx=(b-a)/cells,table=[0];
   const integrate=(from,to)=>(to-from)*(1/speedAt(from)+4/speedAt((from+to)/2)+1/speedAt(to))/6;
   for(let j=0;j<cells;j++)table.push(table[j]+integrate(a+j*dx,a+(j+1)*dx));
   integral={table,dx,integrate};
  }
  const length=integral?integral.table.at(-1):Math.abs(slope)<1e-9?(b-a)/s0:Math.log1p((s1-s0)/s0)/slope;
  segments.push({a,b,s0,slope,out:duration,length,integral});duration+=length;
 }
 return {duration,speedAt,breaks:cuts,outputAt(t){
  if(t<=start)return 0;if(t>=end)return duration;
  const s=segments.find(s=>t<s.b)||segments.at(-1),delta=t-s.a;
  if(s.integral){const {table,dx,integrate}=s.integral,i=Math.min(table.length-2,Math.floor(delta/dx));return s.out+table[i]+integrate(s.a+i*dx,t);}
  return s.out+(Math.abs(s.slope)<1e-9?delta/s.s0:Math.log1p(s.slope*delta/s.s0)/s.slope);
 },sourceAt(t){
  if(t<=0)return start;if(t>=duration)return end;
  const s=segments.find(s=>t<s.out+s.length)||segments.at(-1),dt=t-s.out;
  if(s.integral){
   const {table,dx,integrate}=s.integral;let l=0,h=table.length-1;
   while(h-l>1){const m=(l+h)>>1;if(table[m]<=dt)l=m;else h=m;}
   const origin=s.a+l*dx;let lo=origin,hi=Math.min(s.b,origin+dx);
   for(let j=0;j<20;j++){const m=(lo+hi)/2;if(table[l]+integrate(origin,m)<dt)lo=m;else hi=m;}
   return (lo+hi)/2;
  }
  return clamp(s.a+(Math.abs(s.slope)<1e-9?s.s0*dt:s.s0*Math.expm1(s.slope*dt)/s.slope),s.a,s.b);
 }};
}
const el=(tag,attrs={},text="")=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);e.textContent=text;return e;};
const svg=(tag,attrs={})=>{const e=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
export function createVelocityEditor(root,{getRange,onChange}){
 const details=el("details",{class:"photo-clip-details",id:"photoVelocity"}),body=el("div",{class:"photo-clip-detail-body"});
 const enabled=el("input",{type:"checkbox",id:"photoVelocityEnabled"}),label=el("label",{class:"photo-check"},"Enable speed ramp");label.prepend(enabled);
 const chart=svg("svg",{viewBox:"0 0 280 100",class:"photo-velocity-chart",id:"photoVelocityChart","aria-label":"Source-time velocity envelope",role:"img"});
 const hint=el("small",{class:"photo-gif-hint"},"Scrub the replay and add speed keys. Drag diamonds or edit values below. Speed is in ×; 1× is real time.");
 const actions=el("div",{class:"photo-inline"}),add=el("button",{type:"button",id:"photoVelocityAdd"},"+ Key at playhead"),remove=el("button",{type:"button",id:"photoVelocityRemove"},"Remove key");
 actions.append(add,remove);
 const row=el("div",{class:"photo-velocity-fields"}),time=el("input",{type:"number",min:0,step:.001,id:"photoVelocityTime","aria-label":"Velocity key time (demo seconds)"}),speed=el("input",{type:"number",min:VELOCITY_MIN,max:VELOCITY_MAX,step:.125,id:"photoVelocitySpeed","aria-label":"Velocity key speed"}),ease=el("select",{id:"photoVelocityEase","aria-label":"Velocity transition"});ease.append(el("option",{value:"linear"},"Linear"),el("option",{value:"smooth"},"Smooth"),el("option",{value:"hold"},"Hold"));
 for(const [name,input] of [["Demo time (s)",time],["Speed (×)",speed],["Transition",ease]]){const l=el("label",{},name);l.append(input);row.append(l);}
 const keyList=el("select",{id:"photoVelocityKey","aria-label":"Select velocity key"}),keyLabel=el("label",{class:"photo-select"},"Key");keyLabel.append(keyList);
 const status=el("small",{class:"photo-gif-hint",id:"photoVelocityStatus",role:"status"});
 body.append(label,chart,hint,actions,keyLabel,row,status);details.append(el("summary",{},"Velocity · speed ramp"),body);root.append(details);
 let keys=[],selected=null,scope=null,range=null,busy=false,drag=null,storeKey=null;
 function save(){if(!storeKey)return;try{localStorage.setItem(storeKey,JSON.stringify({enabled:enabled.checked,keys}));}catch{}}
 function notify(){save();onChange();render();}
 function select(k){selected=k;render();}
 function addKey(t){
  if(!range||busy||keys.length>=128)return;
  t=clamp(t,range.start,range.end);
  const current=keys.find(k=>Math.abs(k.time-t)<.0005);
  if(current){select(current);return;}
  const v=velocityTrack(range.start,range.end,range.base,keys).speedAt(t);
  selected={time:t,speed:v,ease:"linear"};keys.push(selected);keys.sort((a,b)=>a.time-b.time);notify();
 }
 function removeKey(){if(!selected||busy)return;keys=keys.filter(k=>k!==selected);selected=null;notify();}
 function edit(t,v,e){if(!selected||busy||!range)return;
  t=clamp(t,range.min,range.max);if(keys.some(k=>k!==selected&&Math.abs(k.time-t)<.0005))return;
  selected.time=t;selected.speed=clamp(v,VELOCITY_MIN,VELOCITY_MAX);selected.ease=["hold","smooth"].includes(e)?e:"linear";keys.sort((a,b)=>a.time-b.time);notify();
 }
 const X=t=>26+244*(t-range.start)/(range.end-range.start),Y=v=>84-72*Math.log2(v/VELOCITY_MIN)/Math.log2(VELOCITY_MAX/VELOCITY_MIN);
 function render(){
  const show=enabled.checked,ok=range&&range.end>range.start;
  for(const node of [chart,hint,actions,row,status])node.hidden=!show;keyLabel.hidden=!show||!keys.length;
  enabled.disabled=busy;add.disabled=busy||!ok||keys.length>=128;remove.disabled=busy||!selected;
  for(const input of [time,speed,ease])input.disabled=busy||!selected;
  keyList.disabled=busy;keyList.replaceChildren(el("option",{value:"-1"},"Select key"),...keys.map((k,i)=>el("option",{value:i},(k.time-range.min).toFixed(3)+" s · "+Number(k.speed.toFixed(3))+"×")));keyList.value=String(keys.indexOf(selected));
  if(selected){if(document.activeElement!==time)time.value=(selected.time-range.min).toFixed(3);if(document.activeElement!==speed)speed.value=Number(selected.speed.toFixed(3));ease.value=selected.ease;}else{time.value=speed.value="";ease.value="linear";}
  chart.replaceChildren();if(!show||!ok)return;
  const line=(x1,y1,x2,y2,stroke)=>chart.append(svg("line",{x1,y1,x2,y2,stroke,"stroke-width":1}));
  for(const v of [.125,1,8]){const y=Y(v);line(26,y,270,y,v===1?"#527b79":"#314455");const label=svg("text",{x:1,y:y+3,fill:"#9db2c5","font-size":9});label.textContent=v+"×";chart.append(label);}
  for(const [x,t,anchor] of [[26,range.start,"start"],[270,range.end,"end"]]){const n=svg("text",{x,y:97,fill:"#9db2c5","font-size":9,"text-anchor":anchor});n.textContent=(t-range.min).toFixed(3)+" s";chart.append(n);}
  const track=velocityTrack(range.start,range.end,range.base,keys),points=[];
  for(let i=0;i<=180;i++){const t=range.start+(range.end-range.start)*i/180;points.push(X(t)+","+Y(track.speedAt(t)));}
  chart.append(svg("polyline",{points:points.join(" "),stroke:"#74c9a6","stroke-width":1.8,fill:"none"}));
  if(range.time>=range.start&&range.time<=range.end)line(X(range.time),10,X(range.time),86,"#d1dce5");
  for(const k of keys.filter(k=>k.time>=range.start&&k.time<=range.end)){const x=X(k.time),y=Y(k.speed),d=svg("path",{d:"M "+x+" "+(y-5)+" L "+(x+5)+" "+y+" "+x+" "+(y+5)+" "+(x-5)+" "+y+" Z",fill:k===selected?"#f2ffe9":"#74c9a6",stroke:"#102029","stroke-width":1});chart.append(d);}
  status.textContent=keys.length+" keys · "+track.duration.toFixed(2)+" s output · game audio follows speed (pitch changes)";
 }
 keyList.onchange=()=>select(keys[Number(keyList.value)]||null);enabled.onchange=notify;add.onclick=()=>addKey(range?.time);remove.onclick=removeKey;
 for(const input of [time,speed,ease])input.onchange=()=>{if(selected&&time.value!==""&&speed.value!==""&&Number.isFinite(Number(time.value))&&Number.isFinite(Number(speed.value)))edit(range.min+Number(time.value),Number(speed.value),ease.value);render();};
 function point(event){const r=chart.getBoundingClientRect();return [(event.clientX-r.left)*280/r.width,(event.clientY-r.top)*100/r.height];}
 chart.onpointerdown=e=>{if(busy||!range||e.button!==0)return;const [x,y]=point(e);let k=keys.filter(k=>k.time>=range.start&&k.time<=range.end).find(k=>Math.hypot(X(k.time)-x,Y(k.speed)-y)<11);if(!k)return;select(k);drag=k;chart.setPointerCapture(e.pointerId);e.preventDefault();};
 chart.onpointermove=e=>{if(!drag)return;const [x,y]=point(e),t=clamp(range.start+(range.end-range.start)*(x-26)/244,range.start,range.end),v=VELOCITY_MIN*2**(clamp((84-y)/72,0,1)*6);edit(t,v,drag.ease);};
 chart.onpointerup=chart.onpointercancel=()=>{drag=null;};
 return {get keys(){return enabled.checked?keys.map(k=>({...k})):null;},get enabled(){return enabled.checked;},refresh(r,job){
  const nextScope=r.recording||r.scope;
  if(scope!==nextScope){scope=nextScope;storeKey=typeof r.recording==="string"?"cstrike.replay.photo.velocity.v1:"+r.recording:null;keys=[];selected=null;enabled.checked=false;try{const saved=JSON.parse(localStorage.getItem(storeKey)||"null");if(saved&&Array.isArray(saved.keys)){velocityTrack(r.min,r.max,r.base,saved.keys);keys=saved.keys;enabled.checked=!!saved.enabled;}}catch{}}
  range=r;busy=job;render();
 }};
}
