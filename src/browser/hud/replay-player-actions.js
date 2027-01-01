import {recordedCameraPlayer} from "./replay-hud.js";
import {movementAdjacent} from "../movement/replay-movement-fog.js";
// Display conventional game-action names, not the recorder's physical binds.
// HLTV provides movement poses, not the client's command buttons.
const BUTTONS={W:3,A:9,S:4,D:10,Space:1,Ctrl:2,M1:0,M2:11,E:5,R:13};
// A remote entity pose carries no ground, ladder or button state. This is a
// conservative motion cue, NOT a reconstruction of +jump. Require a positive
// impulse AND a subsequent gravity-shaped trajectory. Never hold Space
// throughout an airborne arc. Replay history, not render-frame deltas, makes
// this identical while seeking, pausing, or playing at a different speed.
const JUMP_PULSE=.24;
export function inferHltvJump(rows,at,cutoff=-Infinity){
 if(!Array.isArray(rows)||!Number.isFinite(at)||rows.at(-1)?.time!==at||at<cutoff)return null;
 // Reject a gap, absent/dead entity, slot identity change, crouch transition
 // or teleport instead of connecting unrelated positions. Crouch changes
 // the model origin independently of motion, so do not score across them.
 let first=rows.length-1;
 const valid=r=>r?.sample?.source==="storedEntityPose"&&Number.isInteger(r.sample.identity)&&
   [0,1].includes(r.sample.hull)&&Array.isArray(r.sample.origin)&&r.sample.origin.length===3&&
   r.sample.origin.every(Number.isFinite)&&r.time>=cutoff;
 if(!valid(rows.at(-1)))return null;
 while(first>0&&valid(rows[first-1])&&movementAdjacent(rows[first-1],rows[first])&&
       rows[first-1].sample.hull===rows[first].sample.hull&&
       rows[first].time-rows[first-1].time<=.17&&at-rows[first-1].time<=.9)first--;
 const recent=rows.slice(first);
 // Select measurements about 45–150 ms apart to avoid taking noisy
 // finite differences of 100+ Hz snapshots. No interpolation or lookahead.
 const samples=[recent.at(-1)];
 for(let i=recent.length-2;i>=0;i--){
  if(samples[0].time-recent[i].time>=.043)samples.unshift(recent[i]);
 }
 const segments=[];
 for(let i=1;i<samples.length;i++){
  const a=samples[i-1],b=samples[i],dt=b.time-a.time;
  if(dt>.22){segments.push(null);continue;}
  const v=b.sample.origin.map((x,j)=>(x-a.sample.origin[j])/dt);
  const speed=Math.hypot(v[0],v[1]);
  segments.push(speed<=500&&Math.abs(v[2])<=550?{t:b.time,mid:(a.time+b.time)/2,v,speed}:null);
 }
 const gravity=(a,b)=>{const accel=(a.v[2]-b.v[2])/(b.mid-a.mid);return accel>=280&&accel<=1550;};
 const hDelta=(a,b)=>Math.hypot(a.v[0]-b.v[0],a.v[1]-b.v[1]);
 for(let i=segments.length-2;i>=1;i--){
  const prior=segments[i-1],takeoff=segments[i],next=segments[i+1];
  if(!prior||!takeoff||!next||at-next.t>JUMP_PULSE)break;
  // Do not carry the highlight across later implausible intervals.
  if(segments.slice(i+2).some(x=>!x))break;
  const z=takeoff.v[2],before=prior.v[2],after=next.v[2];
  const up=before<=100&&z>=125&&z-before>=120&&after>=30&&gravity(takeoff,next);
  if(up)return {kind:"upward",time:takeoff.t,confirmedAt:next.t};
  // A ladder itself cannot be identified from remote poses. A sustained
  // near-vertical climb followed by a sudden lateral launch and gravity
  // is a jump-like departure candidate, not proof of ladder contact.
  const earlier=segments[i-2];
  const climb=earlier&&earlier.v[2]>=80&&prior.v[2]>=80&&
    Math.abs(earlier.v[2]-prior.v[2])<=75&&earlier.speed<=80&&prior.speed<=80;
  const lateral=takeoff.speed>=150&&hDelta(prior,takeoff)>=150&&next.speed>=100&&hDelta(takeoff,next)<=100;
  if(climb&&lateral&&gravity(takeoff,next))return {kind:"climbDeparture",time:takeoff.t,confirmedAt:next.t};
 }
 return null;
}
export function playerActionState(meta,frame,player,third=false){
 const unavailable={source:"unavailable",label:"No recorded input",keys:{},fire:false};
 if(!meta||!frame||!player||!player.slot)return unavailable;
 const local=frame.pov;
 if(!meta.hltv&&!third&&player.pov&&player.slot===meta.localSlot&&local?.slot===meta.localSlot&&recordedCameraPlayer(local)===meta.localSlot&&!local.spectator&&!local.intermission&&!(Number.isFinite(local.health)&&local.health<=0)&&Number.isInteger(local.usercmd?.buttons)){
  const mask=local.usercmd.buttons;
  return {source:"recorded",label:"Recorded actions",keys:Object.fromEntries(Object.entries(BUTTONS).map(([k,b])=>[k,!!(mask&(1<<b))])),fire:false};
 }
 if(!meta.hltv||player.solid===0)return unavailable;
 const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
 // Gait velocity is reconstructed from recorded entity positions when the
 // server omits its raw velocity. Either can describe motion, never a press.
 const raw=vector(player.velocity)?player.velocity:null;
 const gait=vector(player.gait?.viewVelocity)?player.gait.viewVelocity:null;
 const v=raw&&Math.hypot(raw[0],raw[1])>1?raw:gait??raw;
 const yaw=player.angles?.[1],keys={};
 if(v&&Number.isFinite(yaw)){
  const a=yaw*Math.PI/180,forward=v[0]*Math.cos(a)+v[1]*Math.sin(a),right=v[0]*Math.sin(a)-v[1]*Math.cos(a);
  const limit=Math.max(25,Math.hypot(v[0],v[1])*.22);
  Object.assign(keys,{W:forward>limit,S:forward<-limit,D:right>limit,A:right<-limit});
 }
 if(player.hull===0||player.hull===1)keys.Ctrl=player.hull===1;
 const jump=frame.estimatedJump?.slot===player.slot&&frame.estimatedJump.sampleTime===frame.sampleTime?
   frame.estimatedJump.estimate:null;
 if(jump&&["upward","climbDeparture"].includes(jump.kind))keys.Space=true;
 const event=player.viewEvent,age=frame.time-event?.time;
 const fire=event?.fire===true&&Number.isFinite(age)&&age>=0&&age<=.18;
 if(!Object.keys(keys).length&&!fire)return unavailable;
 return {source:"estimated",label:"Estimated movement",keys,fire,...(jump?{jump:jump.kind}:{})};
}
export function createPlayerActions({onChange=()=>{}}={}){
 let enabled=false,checkbox,overlay,label,fire,keys={},last="",latest=null;
 const spoken={W:"Move forward",A:"Strafe left",S:"Move backward",D:"Strafe right",Ctrl:"Crouch",Space:"Jump",M1:"Primary attack",M2:"Secondary attack",E:"Use",R:"Reload"};
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
 function ensure(){
  if(overlay)return true;
  const settings=document.querySelector("#observerSettings .observer-advanced"),field=document.querySelector("#viewer .field");
  if(!settings||!field)return false;
  const line=make("label","","Player actions");
  line.title="Show recorded POV actions or estimated HLTV movement (K). Dashed Space marks a jump-like impulse, not a recorded keypress. Conventional labels, not physical binds.";
  checkbox=make("input");checkbox.type="checkbox";checkbox.id="playerActionsToggle";line.append(checkbox);settings.prepend(line);
  overlay=make("div","player-actions");overlay.id="playerActions";overlay.hidden=true;overlay.setAttribute("role","group");overlay.setAttribute("aria-label","Observed player game actions");
  label=make("div","player-actions-source");
  const grid=make("div","player-actions-grid");
  for(const name of ["W","A","S","D","Ctrl","Space","M1","M2","E","R"]){
   const el=make("kbd","player-action-key");el.dataset.action=name;el.setAttribute("aria-label",spoken[name]);
   keys[name]=el;grid.append(el);
  }
  fire=make("span","player-actions-fire","Fire");fire.hidden=true;
  overlay.append(label,grid,fire);field.append(overlay);
  // The card stays independent; its height is measured only on resize, not
  // during every replay frame. Hidden/portrait cards reserve no video space.
  const card=document.querySelector("#observedPlayer");
  if(card&&typeof ResizeObserver==="function")new ResizeObserver(()=>{
   const height=card.hidden?0:card.offsetHeight;
   overlay.style.setProperty("--action-card-height",`${height}px`);
  }).observe(card);
  checkbox.addEventListener("change",()=>{enabled=checkbox.checked;draw();onChange(enabled);});
  return true;
 }
 function draw(){
  if(!ensure())return;
  const viewer=document.querySelector("#viewer"),state=latest?playerActionState(...latest):null;
  const visible=enabled&&state?.source!=="unavailable"&&!!state&&viewer?.dataset.hudMode!=="clean"&&viewer?.dataset.freeCamera!=="true";
  overlay.hidden=!visible;
  if(!visible){last="";return;}
  const sig=JSON.stringify(state);if(sig===last)return;last=sig;
  overlay.dataset.source=state.source;label.textContent=state.source==="estimated"?"Estimated":"";
  label.hidden=state.source!=="estimated";
  overlay.setAttribute("aria-label",state.source==="recorded"?"Recorded player actions (conventional keyboard labels)":"Estimated movement from recorded poses, not key presses");
  overlay.title=state.source==="recorded"?"Exact recorded action flags; key labels are conventional.":state.source==="estimated"?"Direction estimated from motion; Ctrl from the recorded hull; dashed Space marks a jump-like impulse from poses. Original physical keys and attack buttons are unknown.":"No original input recorded for this player.";
  for(const [name,element] of Object.entries(keys)){
   const active=state.keys[name],jumpCue=name==="Space"&&state.source==="estimated"&&!!state.jump;
   const status=jumpCue?"inferred":active===undefined?"unknown":active?"active":"inactive";
   element.dataset.state=status;element.textContent=active?name:"";
   element.title=jumpCue?(state.jump==="climbDeparture"?"Inferred jump-like departure after a climb; not a recorded keypress":"Inferred jump from recorded motion; not a recorded keypress"):"";
   element.setAttribute("aria-label",jumpCue?element.title:`${spoken[name]}: ${status}`);
  }
  fire.hidden=!state.fire;fire.setAttribute("aria-label","Recorded fire event (not an attack button)");
 }
 return {
  update(meta,frame,player,third=false){latest=[meta,frame,player,third];draw();},
  refreshLayout(){draw();},
  toggle(){enabled=!enabled;ensure();if(checkbox)checkbox.checked=enabled;draw();onChange(enabled);return enabled;},
  get enabled(){return enabled;},
  get wantsJumpHistory(){const viewer=document.querySelector("#viewer");return enabled&&viewer?.dataset.hudMode!=="clean"&&viewer?.dataset.freeCamera!=="true";},
 };
}
