import {sampleCameraPath,CAMERA_TRACKS} from "./replay-photo-keyframes.js";
import {angleBasis} from "../review/replay-aim-history.js";
import {measurementProject} from "../radar/replay-measurement.js";
import {warpPhotoUv} from "./replay-photo-optics.js";
import {preciseClock} from "../playback/replay-time.js";
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const transform=CAMERA_TRACKS.filter(d=>d.group==="Transform").map(d=>d.id);
export function cameraGuideGeometry(spec,tracks){
 const times=[...new Set(transform.flatMap(id=>(tracks[id]||[]).map(k=>k.time)))].sort((a,b)=>a-b);
 if(!times.length)return {points:[],keys:[]};
 const sample=t=>sampleCameraPath(spec,tracks,t).pose;
 const keys=times.map((time,i)=>({time,index:i+1,pose:sample(time)})),points=[];
 const segments=Math.max(1,Math.min(16,Math.floor(1536/Math.max(1,times.length-1))));
 for(let i=0;i<times.length-1;i++)for(let j=0;j<segments;j++)points.push(sample(times[i]+(times[i+1]-times[i])*j/segments).origin);
 points.push(keys.at(-1).pose.origin);
 return {points,keys};
}
// Invert the rendered lens's monotonic lookup for the editor overlay (no
// frame/video data is modified). Outside the visible image extend radially.
export function displayGuidePoint(p,width,height,distortion=0){
 if(!distortion)return p;
 const x=2*p[0]/width-1,y=2*p[1]/height-1,r=Math.hypot(x,y);if(r<1e-10)return [width/2,height/2];
 const dx=x/r,dy=y/r,limit=1/Math.max(Math.abs(dx),Math.abs(dy));
 const source=radius=>{const [u,v]=warpPhotoUv(.5+.5*dx*radius,.5+.5*dy*radius,distortion);return Math.hypot(2*u-1,2*v-1);};
 const max=source(limit);let a=0,b=limit;
 if(r>=max)a=b=limit*r/Math.max(max,1e-10);
 else for(let j=0;j<16;j++){const m=(a+b)/2;if(source(m)<r)a=m;else b=m;}
 const v=(a+b)/2;return [width*(.5+.5*dx*v),height*(.5+.5*dy*v)];
}
export function cameraGuideEdge(a,b,camera,w,h,distortion=0){
 const forward=angleBasis(camera.angles).forward,za=dot(sub(a,camera.origin),forward),zb=dot(sub(b,camera.origin),forward),near=1.001;
 if(za<near&&zb<near)return null;
 if(za<near)a=lerp(a,b,(near-za)/(zb-za));else if(zb<near)b=lerp(a,b,(near-za)/(zb-za));
 const p=measurementProject(a,camera,w,h),q=measurementProject(b,camera,w,h);if(!p||!q)return null;
 const x=displayGuidePoint(p,w,h,distortion),y=displayGuidePoint(q,w,h,distortion);
 // Clip to image bounds to avoid huge lines when crossing the near plane.
 let lo=0,hi=1;const dx=y[0]-x[0],dy=y[1]-x[1];
 for(const [d,n] of [[-dx,x[0]],[dx,w-x[0]],[-dy,x[1]],[dy,h-x[1]]]){
  if(Math.abs(d)<1e-10){if(n<0)return null;continue;}
  const t=n/d;if(d<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return null;
 }
 return [lerp(x,y,lo),lerp(x,y,hi)];
}
export function drawCameraGuide(canvas,geometry,camera,{time,start,distortion=0}={}){
 const ctx=canvas.getContext("2d");if(!ctx)return;
 const w=canvas.width,h=canvas.height,scale=Math.max(1,w/Math.max(1,canvas.clientWidth||w));ctx.clearRect(0,0,w,h);
 if(!camera?.origin||!camera?.angles||!geometry?.keys.length){canvas.dataset.segments="0";canvas.dataset.keys="0";return;}
 const edge=(a,b)=>cameraGuideEdge(a,b,camera,w,h,distortion),draw=e=>{ctx.moveTo(...e[0]);ctx.lineTo(...e[1]);};
 let segments=0;ctx.save();ctx.lineJoin="round";ctx.lineCap="round";
 ctx.beginPath();for(let i=1;i<geometry.points.length;i++){const e=edge(geometry.points[i-1],geometry.points[i]);if(e){draw(e);segments++;}}
 ctx.strokeStyle="#07121bd9";ctx.lineWidth=3.5*scale;ctx.stroke();ctx.strokeStyle="#65d6eccc";ctx.lineWidth=1.5*scale;ctx.stroke();
 const closest=geometry.keys.reduce((best,k)=>!best||Math.abs(k.time-time)<Math.abs(best.time-time)?k:best,null);
 const stride=Math.max(1,Math.ceil(geometry.keys.length/64));let visible=0;
 for(const k of geometry.keys){if((k.index-1)%stride&&k!==closest&&k!==geometry.keys.at(-1))continue;
  const pos=measurementProject(k.pose.origin,camera,w,h);if(!pos)continue;const p=displayGuidePoint(pos,w,h,distortion);
  if(p[0]<0||p[0]>w||p[1]<0||p[1]>h)continue;
  const current=k===closest,basis=angleBasis(k.pose.angles),head=basis.forward,axis=k.pose.origin.map((v,i)=>v+head[i]*28),dir=edge(k.pose.origin,axis);
  // A small screen-projected camera frustum explains both viewing direction
  // and orientation (including roll). It is an editor gizmo, not scene geometry.
  const half=Math.min(22,Math.max(4,16*Math.tan(k.pose.fov*Math.PI/360))),corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>k.pose.origin.map((v,i)=>v+head[i]*16+basis.right[i]*half*x+basis.up[i]*half*.65*y));
  if(current||geometry.keys.length<=24){ctx.beginPath();for(let i=0;i<4;i++){const a=edge(k.pose.origin,corners[i]),b=edge(corners[i],corners[(i+1)%4]);if(a)draw(a);if(b)draw(b);}ctx.strokeStyle="#09121bbf";ctx.lineWidth=2.3*scale;ctx.stroke();ctx.strokeStyle=current?"#ffcd79c0":"#8be2f18c";ctx.lineWidth=1*scale;ctx.stroke();}
  ctx.strokeStyle="#07121b";ctx.lineWidth=3*scale;if(dir){ctx.beginPath();draw(dir);ctx.stroke();ctx.strokeStyle=current?"#ffcd79":"#8be2f1";ctx.lineWidth=1.4*scale;ctx.stroke();}
  ctx.fillStyle=current?"#ffcd79":"#8be2f1";ctx.strokeStyle="#07121b";ctx.lineWidth=1.5*scale;ctx.beginPath();ctx.rect(p[0]-3.2*scale,p[1]-3.2*scale,6.4*scale,6.4*scale);ctx.fill();ctx.stroke();
  if(current||k.index===1||k.index===geometry.keys.length){const label=k.index+" · "+preciseClock(k.time-start);ctx.font=(11*scale)+"px system-ui";ctx.lineWidth=3*scale;ctx.strokeText(label,p[0]+7*scale,p[1]-7*scale);ctx.fillText(label,p[0]+7*scale,p[1]-7*scale);}
  visible++;
 }
 ctx.restore();canvas.dataset.segments=String(segments);canvas.dataset.keys=String(visible);
}
