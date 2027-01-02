// Display actual measured work, never an invented percentage for unknown work.
const MiB=1024*1024;
const finitePositive=value=>Number.isFinite(value)&&value>0;
const mib=value=>(Math.max(0,value)/MiB).toFixed(value<10*MiB?2:1)+' MiB';
export function elapsedLabel(seconds){
  if(!Number.isFinite(seconds)||seconds<0)return null;
  if(seconds<60)return Math.ceil(seconds)+'s';
  const rounded=Math.ceil(seconds);return Math.floor(rounded/60)+'m '+String(rounded%60).padStart(2,'0')+'s';
}
export function progressReceipt({loaded,total,elapsed=0,unit='bytes'}={}){
  const amount=Number.isFinite(loaded)&&loaded>=0?loaded:null;
  const known=amount!==null&&finitePositive(total)&&amount<=total;
  const show=value=>unit==='bytes'?mib(value):Math.floor(value).toLocaleString();
  const fraction=known?amount/total:null;
  const eta=known&&amount>0&&amount<total&&elapsed>=.5?elapsed*(total-amount)/amount:null;
  return {fraction,eta,detail:[amount!==null?show(amount)+(known?' / '+show(total):''):null,
    known?Math.floor(fraction*100)+'%':null,eta!==null&&elapsedLabel(eta)?'~'+elapsedLabel(eta)+' left':elapsed>=1?elapsedLabel(elapsed)+' elapsed':null].filter(Boolean).join(' · ')};
}
export function createLoadingStages(root){
  const rows=new Map([...root.querySelectorAll('[data-load-stage]')].map(e=>[e.dataset.loadStage,e]));
  const states=new Map();let collapseTimer=null,ticker=null;
  function paint(row,entry){
    const {label,detail,state,loaded,total,unit,started}=entry;
    const receipt=progressReceipt({loaded,total,elapsed:state==='active'?(performance.now()-started)/1000:0,unit});
    row.hidden=false;row.dataset.state=state;
    const heading=row.querySelector('[data-load-label]'),caption=row.querySelector('[data-load-detail]');
    if(heading.textContent!==label)heading.textContent=label;
    const text=[detail,receipt.detail].filter(Boolean).join(' · ');
    if(caption.textContent!==text)caption.textContent=text;
    const bar=row.querySelector('progress');bar.hidden=state!=='active';
    bar.max=1;if(receipt.fraction===null)bar.removeAttribute('value');else bar.value=receipt.fraction;
  }
  const reset=()=>{clearTimeout(collapseTimer);clearInterval(ticker);ticker=null;states.clear();for(const row of rows.values())row.hidden=true;root.hidden=true;};
  const redraw=()=>{
    clearTimeout(collapseTimer);root.hidden=states.size===0;
    const active=[...states.values()].some(s=>s.state==='active');
    if(active&&ticker===null)ticker=setInterval(()=>{if(!document.hidden)for(const [key,state] of states)if(state.state==='active')paint(rows.get(key),state);},1000);
    if(!active){clearInterval(ticker);ticker=null;if(states.size)collapseTimer=setTimeout(reset,3500);}
  };
  function update(key,phase,label,{loaded,total,unit='bytes',detail='',state='active',progressKey=phase}={}){
    const row=rows.get(key);if(!row)return;
    const previous=states.get(key),started=previous?.progressKey===progressKey?previous.started:performance.now();
    const entry={progressKey,started,state,label,detail,loaded,total,unit};states.set(key,entry);paint(row,entry);redraw();
  }
  return {update,done:(key,label,detail='')=>update(key,'done',label,{detail,state:'done'}),
    fail:(key,label,detail='')=>update(key,'failed',label,{detail,state:'failed'}),reset};
}
// Count actual streamed bytes without changing fetch provenance or credentials.
// Per-batch totals are determinate only once all outstanding response sizes
// are known. A representation decoded by HTTP Content-Encoding is unbounded.
export function createTransferMeter(onProgress,fetchImpl=fetch){
  const transfers=new Map();let serial=0,last=0;
  const report=(force=true)=>{
    const now=performance.now();if(!force&&now-last<100)return;last=now;
    const active=[...transfers.values()],loaded=active.reduce((n,r)=>n+r.loaded,0);
    const total=active.length&&active.every(r=>finitePositive(r.total)&&r.loaded<=r.total)?active.reduce((n,r)=>n+r.total,0):null;
    onProgress({loaded,total,files:active.length});
  };
  return async (url,options)=>{
    const id=++serial,item={loaded:0,total:null};transfers.set(id,item);report();
    let response;
    try{response=await fetchImpl(url,options);}catch(e){transfers.delete(id);report();throw e;}
    if(!response.ok||!response.body){transfers.delete(id);report();return response;}
    const encoding=response.headers.get('content-encoding');
    const size=Number(response.headers.get('content-length'));if((!encoding||encoding==='identity')&&finitePositive(size))item.total=size;
    report();
    const stream=response.body.pipeThrough(new TransformStream({transform(chunk,controller){item.loaded+=chunk.byteLength;report(false);controller.enqueue(chunk);},flush(){report();}}));
    const monitored=new Response(stream,{status:response.status,statusText:response.statusText,headers:response.headers});
    // Preserve the actual final URL for the resolver's host allowlist check.
    Object.defineProperty(monitored,'url',{value:response.url});
    return monitored;
  };
}
