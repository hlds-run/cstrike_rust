import test from 'node:test';
import assert from 'node:assert/strict';
import {goldsrcMapCrc,normalizeGoldSrcPath,resolveMapAssets,resolveMapPackage} from '../../src/browser/assets/goldsrc-asset-resolver.js';
function bsp(text='"wad" "C:\\goldsrc\\test.wad"\n"skyname" "test"\n"model" "models/tree.mdl"'){
 const chars=new TextEncoder().encode(text),out=new Uint8Array(124+chars.length+3),v=new DataView(out.buffer);
 v.setInt32(0,30,true);v.setInt32(4,124,true);v.setInt32(8,chars.length,true);out.set(chars,124);
 v.setInt32(12,124+chars.length,true);v.setInt32(16,3,true);out.set([1,2,3],124+chars.length);return out;
}
const bytes=bsp(),crc=goldsrcMapCrc(bytes),entries=[{path:'wrapper/cstrike/maps/test.bsp',bytes},{path:'wrapper/cstrike/test.wad',bytes:new Uint8Array([1,2,3])}];
test('GoldSrc CRC excludes entity lump and omits final xor',()=>{
 assert.equal(crc,0xaa437fe2);assert.equal(goldsrcMapCrc(bsp('"skyname" "other"')),crc);
 assert.notEqual(goldsrcMapCrc(bsp(),'bshift'),crc);
 const invalid=bytes.slice();new DataView(invalid.buffer).setInt32(4,99999,true);assert.throws(()=>goldsrcMapCrc(invalid),/bounds/);
});
test('archive paths normalize, refuse traversal, execution and soundtrack',()=>{
 assert.equal(normalizeGoldSrcPath('myMap/CSstrike/Maps/TEST.BSP'),'maps/test.bsp');
 assert.equal(normalizeGoldSrcPath('maps/test.wad'),'wads/test.wad');
 assert.equal(normalizeGoldSrcPath('wrapper/env/testft.tga'),'gfx/env/testft.tga');
 for(const path of ['../test.bsp','maps/../test.bsp','C:/test.bsp','/maps/test.bsp','sound/music/song.wav','models/test.exe','https://evil/maps/test.bsp','maps/%2e%2e/test.bsp'])assert.equal(normalizeGoldSrcPath(path),null,path);
});
test('package validates exact geometry and resources',()=>{
 const result=resolveMapPackage(entries,{map:'test',game:'cstrike',expectedCrc:crc,availablePaths:['models/tree.mdl','gfx/env/testrt.tga']});
 assert.equal(result.verification,'matched');assert.ok(result.files.has('wads/test.wad'));assert.equal(result.missing.length,5);assert.ok(result.missing.includes('gfx/env/testbk.tga'));assert.ok(!result.missing.includes('models/tree.mdl'));
 assert.equal(resolveMapPackage(entries,{map:'test',expectedCrc:crc+1}),null);
 assert.equal(resolveMapPackage(entries,{map:'test',expectedCrc:0}).verification,'unverified');
 assert.throws(()=>resolveMapPackage([...entries,entries[0]],{map:'test'}),/duplicate/);
});
test('GameBanana resolver skips unauthorized/unsafe records and rejects mismatched BSP',async()=>{
 const paths=[],response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
 const file={_sFile:'test.zip',_nFilesize:3,_sDownloadUrl:'https://gamebanana.com/dl/3',_sAvResult:'clean'};
 const row=id=>({_idRow:id,_sName:'test',_aRootCategory:{_sName:'Maps'},_bHasFiles:true});
 const result=await resolveMapAssets({game:'cstrike',map:'test',expectedCrc:crc,extractArchive:async()=>entries,
   fetchImpl:async url=>{paths.push(url);if(url.includes('Search/'))return response({_aRecords:[row(1),row(2),row(3)]});
     if(url.includes('/Mod/1/'))return response({_sModeratorNotice:'Unauthorized',_aFiles:[file]});
     if(url.includes('/Mod/2/'))return response({_aFiles:[{...file,_sDownloadUrl:'https://evil.invalid/dl/2'}]});
     if(url.includes('/Mod/3/'))return response({_aFiles:[file]});
     if(url===file._sDownloadUrl)return new Response(new Uint8Array([1,2,3]));
     throw Error('Unexpected request');}});
 assert.equal(result.crc,crc);assert.deepEqual(paths.filter(x=>x.includes('/dl/')),['https://gamebanana.com/dl/3']);
});
test('pinned GitHub fallback resolves exact map and referenced package resources',async()=>{
 const paths=[],prefix='counter-strike/test/cstrike/';
 const response=value=>new Response(JSON.stringify(value));
 const result=await resolveMapAssets({game:'cstrike',map:'test',expectedCrc:crc,extractArchive:async()=>[],
   fetchImpl:async url=>{paths.push(url);if(url.includes('Util/Search'))return response({_aRecords:[]});
     if(url.startsWith('https://api.github.com/'))return response({tree:[{type:'blob',path:prefix+'maps/test.bsp'},{type:'blob',path:prefix+'test.wad'},{type:'blob',path:prefix+'sound/music/track.wav'},{type:'blob',path:'counter-strike/other/cstrike/maps/other.bsp'}]});
     if(url.endsWith('/maps/test.bsp'))return new Response(bytes);
     if(url.endsWith('/test.wad'))return new Response(new Uint8Array([1,2,3]));
     throw Error('Unexpected request: '+url);}});
 assert.equal(result.source.provider,'GitHub map archive');assert.ok(result.files.has('wads/test.wad'));assert(!paths.some(x=>x.includes('music')));
});
test('pinned GitHub media path still works if tree API is rate limited',async()=>{
 const paths=[],response=value=>new Response(JSON.stringify(value));
 const result=await resolveMapAssets({game:'cstrike',map:'test',expectedCrc:crc,extractArchive:async()=>[],availablePaths:['models/tree.mdl','gfx/env/testrt.tga','gfx/env/testbk.tga','gfx/env/testlf.tga','gfx/env/testft.tga','gfx/env/testup.tga','gfx/env/testdn.tga'],
   fetchImpl:async url=>{paths.push(url);if(url.includes('Util/Search'))return response({_aRecords:[]});
     if(url.startsWith('https://api.github.com/'))return new Response('',{status:403});
     if(url.endsWith('/maps/test.bsp'))return new Response(bytes);
     if(url.endsWith('/cstrike/test.wad'))return new Response(new Uint8Array([1,2,3]));
     return new Response('',{status:404});}});
 assert.equal(result.source.provider,'GitHub map archive');assert.ok(result.files.has('wads/test.wad'));assert.equal(result.missing.length,0);
 assert(paths.some(x=>x.endsWith('/counter-strike/test/cstrike/maps/test.bsp')));
});
test('verified CDN package is selected only for its recorded CRC and corrupt bytes fall back',async()=>{
 const paths=[], empty=()=>new Response(JSON.stringify({_aRecords:[]}));
 let extracted=false;
 const fetchImpl=async url=>{
  paths.push(url);
  if(url.includes('filecache39.gamebanana.com'))return new Response(new Uint8Array(4366316));
  if(url.includes('Util/Search'))return empty();
  if(url.includes('api.github.com'))return new Response(JSON.stringify({tree:[]}));
  return new Response('',{status:404});
 };
 const opts={game:'cstrike',map:'de_tuscan',expectedCrc:4256015598,extractArchive:async()=>{extracted=true;return [];},fetchImpl};
 assert.equal(await resolveMapAssets(opts),null);
 assert.equal(paths[0],'https://filecache39.gamebanana.com/mods/de_tuscan_3.zip');
 assert(paths.some(u=>u.includes('Util/Search')));
 assert.equal(extracted,false);
 paths.length=0;
 assert.equal(await resolveMapAssets({...opts,expectedCrc:123}),null);
 assert(!paths.some(u=>u.includes('filecache39')));
});
