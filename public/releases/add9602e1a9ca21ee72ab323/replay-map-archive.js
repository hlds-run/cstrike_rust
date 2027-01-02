// Adapt the shared Studio Go decoder in a disposable, bounded worker.
function unpack(message,{signal,onProgress=()=>{},timeout=45000}={},transfer=[]){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const worker=new Worker(new URL('./replay-map-archive-worker.js',import.meta.url),{type:'module'});
    let timer,settled=false;
    const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(result);};
    const abort=()=>finish(signal.reason||Error('Archive extraction cancelled'));
    const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>finish(Error('Archive decoder stopped responding')),timeout);};
    arm();signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=()=>finish(Error('Archive decoder stopped'));
    worker.onmessage=({data})=>{
      if(data.progress){arm();onProgress(data.progress);return;}
      if(data.error)finish(Error(data.error));
      else finish(null,data.entries.map(({path,buffer})=>({path,bytes:new Uint8Array(buffer)})));
    };
    worker.postMessage(message,transfer);
  });
}
export function extractMapArchive(bytes,filename,options={}){
  const copy=bytes.slice();return unpack({bytes:copy,filename,mode:'assets'},options,[copy.buffer]);
}
// Structured-clone the File, not a second full archive ArrayBuffer. The
// disposable worker reads the local file and transfers extracted members.
export function extractReplayArchive(file,options={}){
  return unpack({file,filename:file.name,mode:'demo'},{timeout:180000,...options});
}
