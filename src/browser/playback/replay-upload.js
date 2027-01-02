// The same limit is enforced in the Rust decoder. Local files are passed
// directly to a disposable worker and copied into WASM in bounded slices.
export const MAX_DEM_BYTES=1024*1024*1024;
export const DEM_CHUNK_BYTES=8*1024*1024;
export const DEM_INACTIVITY_MS=180000;
export const DEM_LIMIT_LABEL='1 GiB';
export function readableMiB(bytes){return (bytes/1048576).toFixed(1)+' MiB';}
export async function uploadDemo(file,Input,onProgress=()=>{}){
  if(!(file instanceof Blob)||file.size<544||file.size>MAX_DEM_BYTES)
    throw Error('Expected a GoldSrc DEM file up to '+DEM_LIMIT_LABEL+'.');
  let input=new Input(file.size);
  try{
    onProgress(0,file.size);
    for(let offset=0;offset<file.size;offset+=DEM_CHUNK_BYTES){
      const end=Math.min(file.size,offset+DEM_CHUNK_BYTES);
      const data=new Uint8Array(await file.slice(offset,end).arrayBuffer());
      if(data.byteLength!==end-offset)throw Error('Incomplete DEM upload.');
      input.append(data);
      onProgress(end,file.size);
    }
    // wasm-bindgen transfers ownership of the input object to finish().
    const complete=input;input=null;
    return complete.finish();
  }finally{input?.free();}
}

// Prefer an early actual stored sample rather than the sign-on or frame zero.
export function initialReplayTime(instance,meta){
  const start=!meta.hltv&&Number.isFinite(meta.playbackStart)&&meta.playbackStart>=meta.start&&meta.playbackStart<meta.end?meta.playbackStart:meta.start;
  const vec=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  const hasView=f=>!!(f.pov&&vec(f.pov.origin)&&vec(f.pov.angles)||(f.players||[]).some(p=>vec(p.origin)&&vec(p.angles)&&p.solid!==0));
  try{
    const first=JSON.parse(instance.frame(start)); // also builds the exact stored frame index
    let at=start,preferred=start;
    for(let i=1;i<=80;i++){
      const next=instance.adjacent_frame_time(at,1);
      if(!Number.isFinite(next)||next<=at||next>meta.end)break;at=next;
      if(i<=20)preferred=at;
      if(i>=20&&(i===20||i%8===0)&&hasView(JSON.parse(instance.frame(at))))return at;
    }
    if(hasView(JSON.parse(instance.frame(preferred))))return preferred;
    if(hasView(first))return start;
    return preferred;
  }catch{return start;}
}
