// File-picker and drop routing, with bounded local archive selection.
import {MAX_DEM_BYTES} from './replay-upload.js';
export const MAX_REPLAY_ARCHIVE_BYTES=256*1024*1024;
export const MAX_ARCHIVED_DEM_BYTES=256*1024*1024;
export const REPLAY_ARCHIVE_ACCEPT='.dem,.zip,.rar,.7z,.tar,.gz,.tgz,.bz2,.tbz,.tbz2,.txz,.xz,.tzst,.zst,application/zip,application/x-zip-compressed,application/vnd.rar,application/x-rar-compressed,application/x-7z-compressed,application/x-tar,application/x-compressed-tar,application/gzip,application/x-gzip,application/x-bzip2,application/x-xz,application/zstd,application/x-zstd';
export function isReplayArchiveName(name){
  return typeof name==='string'&&/\.(?:zip|rar|7z|tar|gz|tgz|bz2|tbz|tbz2|txz|xz|tzst|zst)$/i.test(name);
}
export function replayFileKind(name){return /\.dem$/i.test(name||'')?'demo':isReplayArchiveName(name)?'archive':null;}
export function selectArchivedDemos(entries){
  const demos=[],assets=[];
  for(const entry of entries){
    if(replayFileKind(entry.path)==='demo'){
      if(!(entry.bytes instanceof Uint8Array)||entry.bytes.length<544||entry.bytes.length>MAX_ARCHIVED_DEM_BYTES||entry.bytes.length>MAX_DEM_BYTES)continue;
      // Do not list random renamed files as playable GoldSrc demos.
      if(String.fromCharCode(...entry.bytes.subarray(0,6))!=='HLDEMO')continue;
      demos.push(entry);
    }else if(entry.bytes instanceof Uint8Array)assets.push(entry);
  }
  return {demos,assets};
}
export function demoFromArchive(entry){
  // Use only the member basename; never write archive paths to the filesystem.
  return new File([entry.bytes],entry.path.split(/[\\/]/).at(-1),{type:'application/octet-stream'});
}
