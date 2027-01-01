import {createVelocityEditor,velocityTrack} from "./replay-photo-velocity.js";
import {preciseClock} from "../playback/replay-time.js";
const FPS=[10,15,20,24,30,48,60],SIZES=[480,640,960,1280,1600,1920,2560,3840],SPEEDS=[.25,.5,1,2],MAX_FRAMES=900,MAX_SECONDS=30;
const KEY="cstrike.replay.photo.gif.v1",RANGE_KEY="cstrike.replay.photo.clip.range.v1",MAX_SAVED_RANGES=24;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const FORMAT_NAMES={mp4:"MP4",vp9:"WebM VP9",av1:"WebM AV1",gif:"GIF"};
export function gifFramePlan({start,end,min,max,fps,size,speed,aspect,loop,format="gif",compression=8,audio=true,audioBitrate=160000,velocity=null}){
 const video=format!=="gif";
 if(!Object.hasOwn(FORMAT_NAMES,format)||(!video&&(fps>30||size>1920)))throw Error("GIF supports up to 30 FPS and 1920 px. Choose a video format for more.");
 if(video&&(!Number.isFinite(compression)||compression<1||compression>50||![96000,128000,160000,192000,256000].includes(audioBitrate)))throw Error("Invalid output bitrate.");
 if(![start,end,min,max,aspect].every(Number.isFinite)||start<min-1e-6||end>max+1e-6||end<=start||aspect<=0||!FPS.includes(fps)||!SIZES.includes(size)||!SPEEDS.includes(speed))throw Error("Set a valid start and end inside this demo.");
 start=Math.max(start,min);end=Math.min(end,max);
 const track=velocity===null?null:velocityTrack(start,end,speed,velocity);
 const duration=track?track.duration:(end-start)/speed,count=Math.ceil(duration*fps-1e-7);
 if(count<2)throw Error("Select at least two output frames.");
 const maxSeconds=video?60:MAX_SECONDS,maxFrames=video?3600:MAX_FRAMES;
 if(duration>maxSeconds+1e-6||count>maxFrames)throw Error("Maximum "+maxSeconds+" seconds or "+maxFrames+" output frames. Shorten the range or reduce FPS.");
 const dimension=v=>video?Math.max(2,Math.round(v/2)*2):Math.max(1,Math.round(v));
 const width=dimension(aspect>=1?size:size*aspect),height=dimension(aspect>=1?size/aspect:size);
 // GIF stores centiseconds. Alternate 6/7cs etc. instead of rounding
 // every individual frame to the same delay (which drifts at 15/24/30fps).
 const frames=Array.from({length:count},(_,i)=>({time:track?track.sourceAt(i/fps):Math.min(end,start+i*speed/fps),delay:10*(Math.round((i+1)*100/fps)-Math.round(i*100/fps))}));
 const seconds=video?count/fps:frames.reduce((n,f)=>n+f.delay,0)/1000;
 return {start,end,width,height,fps,speed,loop:!!loop,frames,seconds,format,velocity,includeAudio:video&&!!audio,bitrate:Math.round(compression*1000000),audioBitrate,maxSeconds,maxFrames};
}
const wrapAngle=a=>((a+180)%360+360)%360-180;
export function createGifCameraTrack(spec,anchor,rotate=false,bounce=0){
 const base=spec.pose,offset=base.origin.map((v,k)=>v-anchor.origin[k]),yaw=anchor.yaw;
 let target=0,angle=0,velocity=0,lastYaw=yaw,lastOrigin=[...anchor.origin],first=true;
 const strength=clamp(Number(bounce)||0,0,100)/100;
 return (actor,dt)=>{
  if(actor?.origin?.length===3&&actor.origin.every(Number.isFinite))lastOrigin=[...actor.origin];
  if(rotate&&Number.isFinite(actor?.angles?.[1])){
   target+=wrapAngle(actor.angles[1]-lastYaw);lastYaw=actor.angles[1];
  }
  if(!rotate){angle=0;}
  else if(first||strength===0){angle=target;velocity=0;}
  else {
   // Underdamped angular spring, integrated at fixed steps irrespective of
   // export throughput. No discontinuity when angles cross ±180°.
   const omega=18-9*strength,zeta=1-.48*strength;
   const steps=Math.max(1,Math.ceil(dt*240)),step=dt/steps;
   for(let j=0;j<steps;j++){velocity+=(omega*omega*(target-angle)-2*zeta*omega*velocity)*step;angle+=velocity*step;}
  }
  first=false;
  const r=angle*Math.PI/180,c=Math.cos(r),sn=Math.sin(r);
  return {...spec,pose:{...base,origin:[lastOrigin[0]+c*offset[0]-sn*offset[1],lastOrigin[1]+sn*offset[0]+c*offset[1],lastOrigin[2]+offset[2]],angles:[base.angles[0],wrapAngle(base.angles[1]+angle),base.angles[2]]}};
 };
}
function createEncoder(plan,signal){
 const worker=new Worker(new URL(plan.format==="gif"?"./replay-photo-gif-worker.js":"./replay-photo-video-worker.js",import.meta.url),{type:"module"});
 let id=0,pending=null,closed=false;
 function fail(error){if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(error);}}
 function close(){if(closed)return;closed=true;fail(Error("Clip export canceled"));worker.terminate();signal.removeEventListener("abort",close);}
 signal.addEventListener("abort",close,{once:true});
 worker.onmessage=({data:m})=>{if(!pending||m.id!==pending.id)return;const p=pending;pending=null;clearTimeout(p.timer);m.error?p.reject(Error(m.error)):p.resolve(m);};
 worker.onerror=e=>fail(Error(e.message||"GIF encoder failed"));
 function call(kind,args={},transfer=[]){
  if(closed||signal.aborted){for(const item of transfer)item.close?.();return Promise.reject(Error("Clip export canceled"));}
  if(pending)throw Error("Clip encoder is busy");
  const request=++id;
  return new Promise((resolve,reject)=>{
   pending={id:request,resolve,reject,timer:setTimeout(()=>fail(Error("Clip encoder timed out")),120000)};
   try{worker.postMessage({kind,id:request,...args},transfer);}catch(error){for(const item of transfer)item.close?.();fail(error);}
  });
 }
 return {init:()=>{const {frames,...options}=plan;return call("init",{width:plan.width,height:plan.height,loop:plan.loop,plan:{...options,count:frames.length}});},
  add:(bitmap,delay)=>call("frame",{bitmap,delay},[bitmap]),addAudio:pcm=>call("audio",{pcm},[pcm.buffer]),finish:()=>call("finish"),close};
}
const el=(tag,attrs={},text="")=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);e.textContent=text;return e;};
const button=(id,label,fn)=>{const b=el("button",{id,type:"button"},label);b.onclick=fn;return b;};
export function createPhotoGif(root,{getRange,rail,onFitRange,getAspect,getSpec,getTrackTarget,getPath,getPathPreview,getFirstPersonSlot,onMotionChange,captureFrames,mixAudio,getFilename,onRange,onNotice,onBusy,onAvailability}){
 let prefs={};try{prefs=JSON.parse(localStorage.getItem(KEY)||"{}")||{};}catch{}
 let start=null,end=null,scope=null,recording=null,rangeEdited=false,active=false,selected=false,job=null,preview=null,anchor=null,drag=null;
 const fields=[];
 const hint=el("small",{class:"photo-gif-hint"},"Set In/Out at the playhead, right-click the timeline, or drag its green handles. This range belongs only to the clip, not A–B repeat. Lens and color settings apply.");
 root.append(hint);
 const timeRow=(id,label,edge)=>{
  const wrap=el("div",{class:"photo-gif-time"}),own=el("label",{for:id},label),input=el("input",{id,type:"number",min:0,step:".001","aria-label":label+" (seconds)"});
  const mark=button(id+"-mark","Set "+label.toLowerCase(),()=>setEdge(edge,getRange()?.time));
  own.append(input);wrap.append(own,mark);root.append(wrap);fields.push(input,mark);
  input.onchange=()=>{const r=getRange();const value=input.value;input.blur();if(r&&value!==""&&Number.isFinite(Number(value)))setEdge(edge,r.min+Number(value));else refresh();};
  return input;
 };
 const inTime=timeRow("photoGifStart","Start","in"),outTime=timeRow("photoGifEnd","End","out");
 const useLoop=button("photoGifUseAB","Use A–B selection",()=>{const r=getRange();if(r?.loop)setRange(r.loop.a,r.loop.b);});fields.push(useLoop);root.append(useLoop);
 // The extra strip sits directly below the event rail. It follows the
 // rail's exact zoom/gutter geometry but owns only the two clip handles.
 // Normal scrubbing, round markers, A–B and camera diamonds remain separate.
 const lane=el("div",{id:"photoClipLane",role:"group","aria-label":"Clip timeline range",hidden:""});
 const strip=el("div",{class:"photo-clip-strip","aria-hidden":"true"});
 const handles={};
 for(const [edge,label] of [["in","In"],["out","Out"]]){
  const h=button("photoClip-"+edge,label,()=>{});
  h.className="photo-clip-handle";h.dataset.edge=edge;
  h.setAttribute("role","slider");h.setAttribute("aria-label","Clip "+label+" point");h.setAttribute("aria-valuemin","0");h.setAttribute("aria-valuemax","0");h.setAttribute("aria-valuenow","0");
  h.title="Drag Clip "+label+" · arrows nudge 0.1 s · Shift+arrows 1 s";
  handles[edge]=h;
 }
 lane.append(strip,handles.in,handles.out);rail?.append(lane);
 // Fixed to the timeline viewport rather than the zoomable content, so
 // touch users can set both endpoints even on a long zoomed recording.
 const clipTools=el("div",{id:"photoClipTimelineTools",role:"group","aria-label":"Clip timeline controls",hidden:""});
 const markIn=button("photoClipSetIn","Set In",()=>setEdge("in",getRange()?.time));
 const markOut=button("photoClipSetOut","Set Out",()=>setEdge("out",getRange()?.time));
 const fit=button("photoClipFit","Fit clip",()=>{if(end>start)onFitRange?.(start,end);});
 markIn.title="Set clip In at the current playhead";markOut.title="Set clip Out at the current playhead";fit.title="Zoom timeline to the clip range";
 const rangeLabel=el("span",{id:"photoClipRangeLabel",role:"status"});
 clipTools.append(markIn,markOut,fit,rangeLabel);rail?.closest("#timelineViewport")?.after(clipTools);
 for(const e of [markIn,markOut,fit])e.addEventListener("keydown",event=>{if(event.key===" "||event.key==="Enter")event.stopPropagation();});
 function saveRange(){
  if(!recording||!Number.isFinite(start)||!Number.isFinite(end))return;
  try{const parsed=JSON.parse(localStorage.getItem(RANGE_KEY)||"{}"),previous=parsed&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed:{};
   const next=Object.fromEntries(Object.entries(previous).filter(([k])=>k!==recording).slice(-(MAX_SAVED_RANGES-1)));
   next[recording]={start,end};localStorage.setItem(RANGE_KEY,JSON.stringify(next));
  }catch{}
 }
 function syncRecording(r){
  if(!r.ready||!r.recording||r.recording===recording)return;
  recording=r.recording;
  if(rangeEdited){saveRange();return;}
  try{const saved=JSON.parse(localStorage.getItem(RANGE_KEY)||"{}")?.[recording];
   if(saved&&Number.isFinite(saved.start)&&Number.isFinite(saved.end)&&saved.start>=r.min&&saved.start<=r.max&&saved.end>=r.min&&saved.end<=r.max){start=saved.start;end=saved.end;}
  }catch{}
 }
 function setRange(a,b,{commit=true}={}){
  const r=getRange();if(!active||job||!r||!Number.isFinite(a)||!Number.isFinite(b))return false;
  const nextA=clamp(a,r.min,r.max),nextB=clamp(b,r.min,r.max);
  if(nextA===start&&nextB===end)return false;
  start=nextA;end=nextB;rangeEdited=true;invalidate();refresh();if(commit)saveRange();return true;
 }
 function setEdge(edge,value,options){if(!Number.isFinite(value)||start===null||end===null)return false;
  return setRange(edge==="in"?value:start,edge==="out"?value:end,options);
 }
 function railTime(clientX){
  const r=getRange(),rect=rail?.getBoundingClientRect();return r&&rect?.width>0?r.min+(clientX-rect.left)/rect.width*(r.max-r.min):null;
 }
 function updateRangeUi(r){
  const visible=active&&selected&&r&&r.max>r.min&&Number.isFinite(start)&&Number.isFinite(end);
  lane.hidden=clipTools.hidden=!visible;
  if(!visible){return;}
  const pos=t=>100*(t-r.min)/(r.max-r.min);
  const a=pos(start),b=pos(end);strip.style.left=Math.min(a,b)+"%";strip.style.width=Math.abs(b-a)+"%";lane.dataset.valid=String(end>start);
  for(const [edge,h] of Object.entries(handles)){
   const t=edge==="in"?start:end,x=pos(t),label=edge==="in"?"In":"Out";
   h.style.setProperty("--clip-x",x+"%");
   h.disabled=!!job||!r.ready;h.setAttribute("aria-valuemax",String(r.max-r.min));h.setAttribute("aria-valuenow",(t-r.min).toFixed(3));h.setAttribute("aria-valuetext",preciseClock(t-r.min));
   h.title="Clip "+label+" "+preciseClock(t-r.min)+" · drag or use arrow keys";
  }
  // Keep the entire hit area within the axis, including its extremes.
  // When the two clamped hit boxes would overlap, stagger only this strip.
  const width=rail?.clientWidth??0,hw=handles.in.offsetWidth||28;
  if(width>0){const inLeft=clamp(a/100*width-hw,0,Math.max(0,width-hw)),outLeft=clamp(b/100*width,0,Math.max(0,width-hw));lane.dataset.split=String(Math.abs(inLeft-outLeft)<hw);}
  markIn.disabled=markOut.disabled=!!job||!r.ready;fit.disabled=!!job||!r.ready||!(end>start)||!onFitRange;
  const text=end>start?"Clip "+preciseClock(start-r.min)+" – "+preciseClock(end-r.min)+" · "+(end-start).toFixed(3)+" s":"Clip Out must be after In";
  if(rangeLabel.textContent!==text)rangeLabel.textContent=text;
 }
 function bindHandle(edge,h){
  h.addEventListener("pointerdown",e=>{
   if(drag||h.disabled||e.button!==0&&e.pointerType!=="touch")return;
   const at=railTime(e.clientX);if(!Number.isFinite(at))return;
   e.stopPropagation();e.preventDefault();h.focus({preventScroll:true});
   const original=edge==="in"?start:end;
   drag={id:e.pointerId,edge,offset:original-at,a:start,b:end,edited:rangeEdited,moved:false};lane.dataset.dragging="true";
   try{h.setPointerCapture(e.pointerId);}catch{}
  });
  h.addEventListener("pointermove",e=>{
   if(drag?.id!==e.pointerId||drag.edge!==edge)return;
   e.stopPropagation();e.preventDefault();const at=railTime(e.clientX);if(Number.isFinite(at)&&setEdge(edge,at+drag.offset,{commit:false}))drag.moved=true;
  });
  const finish=(e,canceled)=>{
   if(drag?.id!==e.pointerId||drag.edge!==edge)return;e.stopPropagation();e.preventDefault();
   const d=drag;drag=null;delete lane.dataset.dragging;
   if(d.moved){if(canceled){start=d.a;end=d.b;rangeEdited=d.edited;refresh();}else saveRange();}
  };
  h.addEventListener("pointerup",e=>finish(e,false));h.addEventListener("pointercancel",e=>finish(e,true));h.addEventListener("lostpointercapture",e=>finish(e,true));
  h.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();});
  h.addEventListener("keydown",e=>{
   if(e.key===" "||e.key==="Enter"){e.preventDefault();e.stopPropagation();return;}
   if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();e.stopPropagation();if(h.disabled)return;
   const r=getRange(),value=edge==="in"?start:end;
   setEdge(edge,e.key==="Home"?r.min:e.key==="End"?r.max:value+(e.key==="ArrowLeft"?-1:1)*(e.shiftKey?1:.1));
  });
 }
 for(const [edge,h] of Object.entries(handles))bindHandle(edge,h);
 if(rail&&typeof ResizeObserver==="function")new ResizeObserver(()=>{if(active&&selected)updateRangeUi(getRange());}).observe(rail);
 // Empty lane area is not a seek target. This suppresses the event rail's
 // pointer capture without swallowing normal interactions above the lane.
 for(const type of ["pointerdown","pointermove","pointerup","click","dblclick"])lane.addEventListener(type,e=>e.stopPropagation());
 function select(id,label,values,labels,value){
  const row=el("label",{class:"photo-select"},label),input=el("select",{id,"aria-label":label});
  values.forEach((v,i)=>input.append(el("option",{value:v},labels[i])));input.value=String(values.includes(value)?value:values[0]);row.append(input);root.append(row);fields.push(input);input.onchange=()=>{invalidate();persist();refresh();};return input;
 }
 const format=select("photoClipFormat","Format",["mp4","vp9","av1","gif"],["MP4 · H.264","WebM · VP9","WebM · AV1","GIF · image"],prefs.format||"mp4");
 const formatHint=el("small",{class:"photo-gif-hint"});root.append(formatHint);
 const presets={telegram:{format:"mp4",size:1280,fps:30,bitrate:4,audio:false},share:{format:"mp4",size:1920,fps:30,bitrate:8,audio:true},compact:{format:"vp9",size:1280,fps:30,bitrate:3,audio:true},modern:{format:"av1",size:1920,fps:30,bitrate:4,audio:true},gif:{format:"gif",size:640,fps:15,bitrate:8,audio:false}};
 const preset=select("photoClipPreset","Preset",["custom",...Object.keys(presets)],["Custom","Telegram animation","Share video","Compact video","AV1 efficient","Classic GIF"],"custom");
 root.insertBefore(format.parentElement,root.firstChild);root.insertBefore(preset.parentElement,format.parentElement);root.insertBefore(formatHint,format.parentElement.nextSibling);
 const fps=select("photoGifFps","Frame rate",FPS,FPS.map(v=>v+" FPS"),FPS.includes(prefs.fps)?prefs.fps:30);
 const size=select("photoGifSize","Long edge",SIZES,SIZES.map(v=>v+" px"),SIZES.includes(prefs.size)?prefs.size:1280);
 const aspect=select("photoClipAspect","Aspect ratio",["viewport","16:9","9:16","1:1","4:3"],["Viewport","16:9 · wide","9:16 · vertical","1:1 · square","4:3 · classic"],prefs.aspect||"viewport");
 const bitrateRow=el("label",{class:"photo-slider"}),bitrateHeader=el("span",{},"Video bitrate"),bitrateValue=el("output"),bitrate=el("input",{id:"photoClipBitrate",type:"range",min:1,max:50,step:1,"aria-label":"Video bitrate (Mbps)"});
 bitrateHeader.append(bitrateValue);bitrateRow.append(bitrateHeader,bitrate);root.append(bitrateRow);bitrate.value=String(clamp(Number(prefs.bitrate)||8,1,50));fields.push(bitrate);bitrate.oninput=()=>{invalidate();persist();refresh();};
 const sound=el("input",{id:"photoClipAudio",type:"checkbox"}),soundRow=el("label",{class:"photo-check"},"Include game audio");soundRow.prepend(sound);sound.checked=prefs.audio!==false;root.append(soundRow);fields.push(sound);sound.onchange=()=>{invalidate();persist();refresh();};
 const audioBitrate=select("photoClipAudioBitrate","Audio bitrate",[96000,128000,160000,192000,256000],["96 kbps","128 kbps","160 kbps","192 kbps","256 kbps"],prefs.audioBitrate||160000);
 const speed=select("photoGifSpeed","Animation speed",SPEEDS,["¼×","½×","1×","2×"],SPEEDS.includes(prefs.speed)?prefs.speed:1);
 const motion=select("photoGifMotion","Camera motion",["fixed","follow","angle","path","first"],["Fixed","Follow player","Follow player angle","Camera keyframes","First-person (recorded)"],prefs.motion);
 motion.title="Choose fixed, player-following, authored keyframes or the recorded first-person camera.";
 const motionHint=el("small",{class:"photo-gif-hint"});root.append(motionHint);
 motion.onchange=()=>{invalidate();persist();refresh();onMotionChange?.(motion.value);};
 const bounceRow=el("label",{class:"photo-slider"}),bounceHeader=el("span",{},"Camera bounce"),bounceValue=el("output"),bounce=el("input",{id:"photoGifBounce",type:"range",min:0,max:100,step:5,"aria-label":"Camera bounce"});
 bounceHeader.append(bounceValue);bounceRow.append(bounceHeader,bounce);root.append(bounceRow);bounce.value=String(clamp(Number(prefs.bounce)||0,0,100));fields.push(bounce);
 bounce.oninput=()=>{invalidate();persist();refresh();};
 const anchorRow=el("div",{class:"photo-gif-anchor"}),anchorButton=button("photoGifAnchor","Anchor current view",()=>{const r=getRange(),target=getTrackTarget();if(r&&target){anchor={...target,time:r.time};invalidate();refresh();}}),anchorHint=el("small",{class:"photo-gif-hint"});
 anchorRow.append(anchorButton,anchorHint);root.append(anchorRow);fields.push(anchorButton);
 const common=el("div",{class:"photo-clip-common"});root.insertBefore(common,fps.parentElement);common.append(fps.parentElement,size.parentElement);root.insertBefore(aspect.parentElement,common.nextSibling);
 const advanced=el("details",{id:"photoClipAdvanced",class:"photo-clip-details"}),advancedBody=el("div",{class:"photo-clip-detail-body"});
 advanced.append(el("summary",{},"Compression & timing"),advancedBody);
 root.insertBefore(advanced,bitrateRow);advancedBody.append(bitrateRow,audioBitrate.parentElement,speed.parentElement);
 const velocity=createVelocityEditor(root,{getRange,onChange:()=>{invalidate();refresh();}});
 root.insertBefore(root.querySelector("#photoVelocity"),advanced.nextSibling);
 const cameraSettings=el("details",{id:"photoClipCameraSettings",class:"photo-clip-details"}),cameraBody=el("div",{class:"photo-clip-detail-body"});
 cameraSettings.append(el("summary",{},"Camera motion"),cameraBody);root.insertBefore(cameraSettings,motion.parentElement);cameraBody.append(motion.parentElement,motionHint,bounceRow,anchorRow);
 if(motion.value!=="fixed")cameraSettings.open=true;
 preset.onchange=()=>{const p=presets[preset.value];if(!p)return;format.value=p.format;size.value=String(p.size);fps.value=String(p.fps);bitrate.value=String(p.bitrate);sound.checked=p.audio;aspect.value=p.format==="gif"?"viewport":"16:9";invalidate();persist();refresh();};
 const repeat=el("input",{id:"photoGifLoop",type:"checkbox"}),repeatRow=el("label",{class:"photo-check"},"Loop preview / GIF");repeatRow.prepend(repeat);repeat.checked=prefs.loop!==false;repeat.onchange=()=>{invalidate();persist();refresh();};advancedBody.append(repeatRow);fields.push(repeat);
 const detail=el("small",{id:"photoGifDetail",class:"photo-gif-hint",role:"status"}),progress=el("progress",{id:"photoGifProgress",max:1,value:0,hidden:""}),status=el("small",{id:"photoGifStatus",class:"photo-gif-hint",role:"status"}),exportButton=button("photoGifExport","Export GIF",()=>void run()),previewButton=button("photoGifPreview","Preview GIF",()=>void run(true)),cancelButton=button("photoGifCancel","Cancel",()=>cancel("Clip export canceled"));
 const actions=el("div",{class:"photo-inline photo-clip-actions"});actions.append(previewButton,exportButton);
 const previewBox=el("div",{class:"photo-gif-preview",hidden:""}),previewImage=el("img",{id:"photoGifPreviewImage",alt:"Rendered GIF preview",hidden:""}),previewVideo=el("video",{id:"photoClipPreviewVideo",controls:"",playsinline:"",preload:"metadata",hidden:"","aria-label":"Rendered clip preview"}),previewMeta=el("small",{class:"photo-gif-hint"});
 const expanded=el("dialog",{id:"photoGifExpanded","aria-label":"Clip preview"}),largeImage=el("img",{alt:"Rendered GIF preview at larger size",hidden:""}),largeVideo=el("video",{controls:"",playsinline:"",preload:"metadata",hidden:"","aria-label":"Enlarged clip preview"}),largeActions=el("div",{class:"photo-inline"});
 const videoPreview=()=>preview?.format!=="gif";previewVideo.addEventListener("keydown",e=>e.stopPropagation());
 function setPreviewMedia(large=false){
  if(!preview)return;const img=large?largeImage:previewImage,vid=large?largeVideo:previewVideo;
  img.hidden=videoPreview();vid.hidden=!videoPreview();
  if(videoPreview()){vid.loop=repeat.checked;vid.src=preview.url;}else img.src=preview.url;
 }
 function clearMedia(media){media.removeAttribute("src");if(media.tagName==="VIDEO"){media.pause();media.load();}}
 function replayImage(){if(!preview)return;if(videoPreview()){const v=expanded.open?largeVideo:previewVideo;v.currentTime=0;void v.play().catch(()=>{});return;}URL.revokeObjectURL(preview.url);preview.url=URL.createObjectURL(preview.blob);setPreviewMedia();if(expanded.open)setPreviewMedia(true);}
 const replay=button("photoGifReplay","Replay",replayImage),enlarge=button("photoGifEnlarge","Enlarge",()=>{if(preview){previewVideo.pause();setPreviewMedia(true);expanded.showModal();}});
 const largeSave=button("photoGifLargeSave","Download",download);
 largeActions.append(button("photoGifLargeReplay","Replay",replayImage),largeSave,button("photoGifLargeClose","Close",()=>expanded.close()));
 expanded.append(largeImage,largeVideo,largeActions);expanded.addEventListener("keydown",e=>e.stopPropagation());expanded.addEventListener("close",()=>{clearMedia(largeImage);clearMedia(largeVideo);});
 const previewActions=el("div",{class:"photo-inline"});previewActions.append(replay,enlarge);previewBox.append(previewImage,previewVideo,previewMeta,previewActions);
 cancelButton.hidden=true;const footer=el("div",{class:"photo-clip-footer"});footer.append(detail,actions,progress,cancelButton,status);root.append(footer,previewBox,expanded);
 function invalidate(){if(!preview)return;if(expanded.open)expanded.close();clearMedia(largeImage);clearMedia(largeVideo);URL.revokeObjectURL(preview.url);preview=null;clearMedia(previewImage);clearMedia(previewVideo);previewBox.hidden=true;exportButton.textContent="Export "+FORMAT_NAMES[format.value];status.textContent="Preview needs an update";}
 function download(){if(!preview)return;el("a",{href:preview.url,download:preview.filename}).click();status.textContent=preview.label.replace(" ready"," saved");onNotice(FORMAT_NAMES[preview.format]+" exported");}
 function persist(){try{localStorage.setItem(KEY,JSON.stringify({format:format.value,aspect:aspect.value,bitrate:Number(bitrate.value),audio:sound.checked,audioBitrate:Number(audioBitrate.value),fps:Number(fps.value),size:Number(size.value),speed:Number(speed.value),loop:repeat.checked,motion:motion.value,bounce:Number(bounce.value)}));}catch{}}
 function plan(){
  const r=getRange();if(!r?.ready)throw Error("Wait until the demo has finished decoding.");
  const p=gifFramePlan({start,end,min:r.min,max:r.max,fps:Number(fps.value),size:Number(size.value),speed:Number(speed.value),aspect:aspect.value==="viewport"?getAspect():(()=>{const [w,h]=aspect.value.split(":").map(Number);return w/h;})(),loop:repeat.checked,format:format.value,compression:Number(bitrate.value),audio:sound.checked,audioBitrate:Number(audioBitrate.value),velocity:velocity.keys});
  const following=["follow","angle"].includes(motion.value),target=following?(anchor||getTrackTarget()):null;
  if(following&&!target)throw Error("Select a player with a recorded position to follow.");
  if(motion.value==="angle"&&!Number.isFinite(target?.yaw))throw Error("The selected player has no recorded angle.");
  const path=motion.value==="path"||motion.value==="first"&&getPathPreview()?getPath():null;
  if(motion.value==="path"&&!Object.values(path||{}).some(keys=>keys.length>=2)&&new Set(Object.values(path||{}).flatMap(keys=>keys.map(k=>k.time))).size<2)throw Error("Add at least two camera key times in the Path tab.");
  const firstSlot=motion.value==="first"?getFirstPersonSlot():null;
  if(motion.value==="first"&&firstSlot==null)throw Error("Select a recorded first-person player.");
  return {...p,track:target,rotate:motion.value==="angle",bounce:Number(bounce.value),path,firstSlot,motion:motion.value};
 }
 function signature(p){const {frames,...options}=p;return JSON.stringify(options);}
 function refresh(){
  if(!active)return;const r=getRange();if(!r){updateRangeUi(null);return;}
  if(scope!==r.scope||start===null||end===null){scope=r.scope;recording=null;rangeEdited=false;anchor=null;invalidate();start=clamp(r.time,r.min,Math.max(r.min,r.max-3));end=Math.min(r.max,start+3);}
  syncRecording(r);
  start=clamp(start,r.min,r.max);end=clamp(end,r.min,r.max);
  for(const [input,value] of [[inTime,start],[outTime,end]]){input.max=String(r.max-r.min);if(document.activeElement!==input||job)input.value=(value-r.min).toFixed(3);}
  for(const input of fields)input.disabled=!!job;
  useLoop.disabled=!!job||!r.loop;
  bounceRow.hidden=motion.value!=="angle";bounceValue.textContent=bounce.value==="0"?"Locked":bounce.value+"%";
  anchorRow.hidden=!["follow","angle"].includes(motion.value);anchorButton.disabled=!!job||!getTrackTarget();
  motionHint.textContent=motion.value==="path"?"Uses independent camera, lens and grade keys.":motion.value==="first"?"Recorded player view and weapon with image-space optics. Enable Preview animation in Path for animated lens and grade; no positional DOF.":"";motionHint.hidden=!motionHint.textContent;
  anchorHint.textContent=anchor?"Anchored at "+preciseClock(anchor.time-r.min)+" · player "+anchor.slot:"Uses the current playhead and selected player. Anchor before scrubbing.";
  velocity.refresh({...r,start,end,base:Number(speed.value)},!!job);
 const isGif=format.value==="gif";
  preset.value=Object.entries(presets).find(([,p])=>p.format===format.value&&p.size===Number(size.value)&&p.fps===Number(fps.value)&&(isGif||p.bitrate===Number(bitrate.value)&&p.audio===sound.checked&&aspect.value==="16:9"))?.[0]||"custom";
  if(isGif){if(Number(fps.value)>30)fps.value="30";if(Number(size.value)>1920)size.value="1920";}
  for(const opt of fps.options)opt.disabled=isGif&&Number(opt.value)>30;
  for(const opt of size.options)opt.disabled=isGif&&Number(opt.value)>1920;
  bitrateRow.hidden=soundRow.hidden=isGif;sound.disabled=!!job;soundRow.title=velocity.enabled?"Game audio follows the speed ramp; pitch changes naturally":"";soundRow.lastChild.textContent="Include game audio";audioBitrate.parentElement.hidden=isGif||!sound.checked;bitrateValue.textContent=bitrate.value+" Mbps";
  formatHint.textContent=isGif?"Image animation · 256 colors · no audio":format.value==="mp4"?"Best for Telegram, phones and sharing · H.264 / AAC":"Smaller modern video · "+(format.value==="vp9"?"VP9":"AV1")+" / Opus · check player compatibility";
  previewButton.textContent="Preview "+FORMAT_NAMES[format.value];exportButton.textContent=(preview?"Download ":"Export ")+FORMAT_NAMES[format.value];largeSave.textContent="Download "+FORMAT_NAMES[format.value];
  previewButton.disabled=!!job;
  try{const p=plan();if(preview&&preview.key!==signature(p))invalidate();detail.textContent=preciseClock(start-r.min)+" – "+preciseClock(end-r.min)+" · "+p.width+" × "+p.height+" · "+p.frames.length+" frames · "+p.seconds.toFixed(2)+" s · max "+Math.min(p.maxSeconds,p.maxFrames/p.fps)+" s output"+(p.velocity!==null?" · velocity ramp"+(!p.includeAudio?" · silent":""):"")+(p.format==="gif"?"":" · ~"+((p.bitrate+(p.includeAudio?p.audioBitrate:0))*p.seconds/8/1048576).toFixed(1)+" MiB target");exportButton.disabled=!!job;onAvailability(!job);}
  catch(error){detail.textContent=error.message;exportButton.disabled=true;previewButton.disabled=true;onAvailability(false);}
  onRange(selected&&end>start?{start,end,min:r.min,max:r.max}:null);updateRangeUi(r);
 }
 function cancel(reason="Clip export canceled"){if(!job)return;job.reason=reason;job.controller.abort();status.textContent=reason+"…";}
 async function run(previewOnly=false){
  if(job||!active)return;if(preview&&!previewOnly){download();return;}invalidate();let p,spec;
  try{p=plan();spec=getSpec();if(!spec)throw Error("Photo camera not ready.");}catch(error){status.textContent=error.message;return;}
  const current={controller:new AbortController(),reason:"Clip export canceled"};job=current;const signal=current.controller.signal;
  let encoder;
  onBusy(true);refresh();progress.hidden=false;progress.max=p.frames.length;progress.value=0;cancelButton.hidden=false;status.textContent="Preparing "+FORMAT_NAMES[p.format]+" · keep this tab visible";
  try{
   encoder=createEncoder(p,signal);await encoder.init();
   const captured=await captureFrames(p,spec,signal,async(bitmap,i)=>{
    const result=await encoder.add(bitmap,p.frames[i].delay);
    if(signal.aborted)throw Error(current.reason);
    progress.value=i+1;status.textContent="Rendering "+(i+1)+" / "+p.frames.length+" · "+(result.bytes/1048576).toFixed(1)+" MiB";
   });
   let audioResult=null;
   if(p.includeAudio){status.textContent="Mixing game audio…";audioResult=await mixAudio(p,captured,signal,(n,total)=>{status.textContent="Loading sound effects "+n+" / "+total;});status.textContent="Encoding game audio…";await encoder.addAudio(audioResult.pcm);}
   status.textContent="Finalizing "+FORMAT_NAMES[p.format]+"…";
   const result=await encoder.finish();
   if(signal.aborted||!active||job!==current)throw Error(current.reason);
   const blob=new Blob([result.bytes],{type:p.format==="gif"?"image/gif":p.format==="mp4"?"video/mp4":"video/webm"}),url=URL.createObjectURL(blob);
   const label=FORMAT_NAMES[p.format]+" ready · "+p.width+" × "+p.height+" · "+result.frames+" frames · "+(result.bytes.byteLength/1048576).toFixed(1)+" MiB"+(audioResult?" · "+(audioResult.scheduled?audioResult.scheduled+" recorded cues":"No audible recorded cues")+(audioResult.missing?" · "+audioResult.missing+" missing assets":""):"");
   preview={url,blob,key:signature(p),filename:getFilename(p.start,p.format),format:p.format,label};
   setPreviewMedia();previewBox.hidden=false;previewMeta.textContent=label;exportButton.textContent="Download "+FORMAT_NAMES[p.format];
   status.textContent=label;onNotice("Clip preview ready");
   if(!previewOnly)download();else previewBox.scrollIntoView({block:"nearest"});

  }catch(error){status.textContent=signal.aborted?current.reason:"Clip export failed · "+String(error.message||error);}
  finally{encoder?.close();if(job===current){job=null;cancelButton.hidden=true;progress.hidden=true;onBusy(false);if(active)refresh();}}
 }
 return {get busy(){return !!job;},get canExport(){return !exportButton.disabled;},run,open(){active=true;refresh();},close(){if(drag?.moved)saveRange();drag=null;delete lane.dataset.dragging;active=false;selected=false;updateRangeUi(null);onRange(null);cancel();invalidate();},select(v){selected=v;if(!v)previewVideo.pause();if(active)refresh();},refresh,cancel,invalidate, get hasPreview(){return !!preview;},get formatLabel(){return FORMAT_NAMES[format.value];},get motion(){return motion.value;},setMotion(v){if(job||!["fixed","follow","angle","path","first"].includes(v))return;motion.value=v;invalidate();persist();refresh();onMotionChange?.(v);},mark(edge,t){return setEdge(edge,t);},usePath(a,b){if(job)return;setRange(a,b);this.setMotion("path");refresh();}};
}
