// Shared decoder built by HLDS.run Docs from tools/maparchive (MIT).
// Pin executable resources by content; fail closed if Studio replaces them.
const ROOT='https://hlds-run.github.io/docs/map-archive-runtime/';
const V2_HASHES={
  'wasm_exec.js':'0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14',
  'map-archive.wasm.gz':'babd91038a235356e262dab7085f985b7f336186e2e601a8e0ad314e578fe2ac'
};
const VERSIONS={assets:{version:'v2',memory:'300MiB',hashes:V2_HASHES},demo:{version:'v2',memory:'640MiB',hashes:V2_HASHES}};
const LIMIT=16*1024*1024,CHUNK=8*1024*1024,MAX_INPUT=256*1024*1024;
async function bounded(stream){const reader=stream.getReader(),pieces=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;if((total+=value.length)>LIMIT)throw Error('Archive decoder too large');pieces.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}const result=new Uint8Array(total);let at=0;for(const p of pieces){result.set(p,at);at+=p.length;}return result;}
async function load(name,config){const r=await fetch(ROOT+config.version+'/'+name,{credentials:'omit',mode:'cors',redirect:'error'});if(!r.ok||!r.body)throw Error('Studio archive decoder unavailable');const bytes=await bounded(r.body),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(digest!==config.hashes[name])throw Error('Studio archive decoder integrity check failed');return bytes;}
async function readFile(file){
  if(!(file instanceof Blob)||file.size<=0||file.size>MAX_INPUT)throw Error('Archive exceeds 256 MiB.');
  const result=new Uint8Array(file.size);
  for(let offset=0;offset<result.length;offset+=CHUNK){
    const end=Math.min(offset+CHUNK,result.length),chunk=new Uint8Array(await file.slice(offset,end).arrayBuffer());
    if(chunk.length!==end-offset)throw Error('Incomplete archive read');
    result.set(chunk,offset);self.postMessage({progress:{phase:'read',bytes:end,total:result.length}});
  }
  return result;
}
self.onmessage=async({data})=>{
 self.onmessage=null;
 try{
  const mode=data.mode==='demo'?'demo':'assets',config=VERSIONS[mode];
  const input=data.file?await readFile(data.file):data.bytes;
  self.postMessage({progress:{phase:'runtime'}});
  const [script,compressed]=await Promise.all([load('wasm_exec.js',config),load('map-archive.wasm.gz',config)]);
  const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));try{await import(url);}finally{URL.revokeObjectURL(url);}
  const bytes=await bounded(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')));
  const go=new globalThis.Go();go.env.GOMEMLIMIT=config.memory;
  const {instance}=await WebAssembly.instantiate(bytes,go.importObject);go.run(instance).catch(()=>self.postMessage({error:'Archive decoder exited'}));
  if(!self.studioUnpackMapArchive)throw Error('Archive decoder failed to initialize');
  const entries=[],onMember=(path,value)=>entries.push({path,buffer:value.buffer});
  self.postMessage({progress:{phase:'scan'}});
  const result=mode==='demo'?self.studioUnpackMapArchive(input,onMember,{mode:'demo',filename:data.filename,onProgress:p=>self.postMessage({progress:p})}):self.studioUnpackMapArchive(input,onMember);
  if(result.error)throw Error(result.error.slice(0,320));
  self.postMessage({entries},entries.map(e=>e.buffer));
 }catch(e){self.postMessage({error:String(e.message||e).slice(0,320)});}
};
