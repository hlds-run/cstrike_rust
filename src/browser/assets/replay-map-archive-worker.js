// Shared decoder built by HLDS.run Docs from tools/maparchive (MIT).
// Pin both executable resources by content; fail closed if Studio replaces them.
const ROOT='https://hlds-run.github.io/docs/map-archive-runtime/v1/';
const HASHES={
 'wasm_exec.js':'0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14',
 'map-archive.wasm.gz':'9337544ab15ab2334b68cd0e07dea7ad8dd79876a6b7399d8ab9d79d969f998b'
};
const LIMIT=12*1024*1024;
async function bounded(stream){const reader=stream.getReader(),pieces=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;if((total+=value.length)>LIMIT)throw Error('Archive decoder too large');pieces.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}const result=new Uint8Array(total);let at=0;for(const p of pieces){result.set(p,at);at+=p.length;}return result;}
async function load(name){const r=await fetch(ROOT+name,{credentials:'omit',mode:'cors',redirect:'error'});if(!r.ok||!r.body)throw Error('Studio archive decoder unavailable');const bytes=await bounded(r.body),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(digest!==HASHES[name])throw Error('Studio archive decoder integrity check failed');return bytes;}
self.onmessage=async({data})=>{
 self.onmessage=null;
 try{
  const [script,compressed]=await Promise.all([load('wasm_exec.js'),load('map-archive.wasm.gz')]);
  const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));try{await import(url);}finally{URL.revokeObjectURL(url);}
  const bytes=await bounded(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')));
  const go=new globalThis.Go();go.env.GOMEMLIMIT='300MiB';
  const {instance}=await WebAssembly.instantiate(bytes,go.importObject);go.run(instance).catch(()=>self.postMessage({error:'Archive decoder exited'}));
  if(!self.studioUnpackMapArchive)throw Error('Archive decoder failed to initialize');
  const entries=[],result=self.studioUnpackMapArchive(data.bytes,(path,value)=>entries.push({path,buffer:value.buffer}));
  if(result.error)throw Error(result.error.slice(0,320));
  self.postMessage({entries},entries.map(e=>e.buffer));
 }catch(e){self.postMessage({error:String(e.message||e).slice(0,320)});}
};
