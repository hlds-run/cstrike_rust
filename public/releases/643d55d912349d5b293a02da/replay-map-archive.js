// Adapt the shared Studio Go decoder in a disposable, bounded worker.
export function extractMapArchive(bytes,filename,{signal}={}){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const worker=new Worker(new URL('./replay-map-archive-worker.js',import.meta.url),{type:'module'});
    let timer;const finish=(error,result)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(result);};
    const abort=()=>finish(signal.reason||Error('Archive extraction cancelled'));
    timer=setTimeout(()=>finish(Error('Archive extraction timed out')),45000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=()=>finish(Error('Archive decoder stopped'));
    worker.onmessage=({data})=>data.error?finish(Error(data.error)):finish(null,data.entries.map(({path,buffer})=>({path,bytes:new Uint8Array(buffer)})));
    const copy=bytes.slice();worker.postMessage({bytes:copy,filename},[copy.buffer]);
  });
}
