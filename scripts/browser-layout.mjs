import path from "node:path";
import { readFile, mkdir, writeFile, stat, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mapping = JSON.parse(await readFile(path.join(root, "scripts/browser-layout.json"), "utf8"));
const slash=path.posix;
const entries = Object.entries(mapping).map(([original, canonical])=>["web/"+original,canonical]);
// Generated WASM packages are not checked into src; their imports remain
// relative to the owning module in the canonical source tree.
entries.push(["web/pkg","src/browser/playback/pkg"],["web/render-pkg","src/browser/render/render-pkg"],["web/render-gl-pkg","src/browser/render/render-gl-pkg"]);
const forward = new Map(entries), reverse = new Map(entries.map(([a,b])=>[b,a]));
function translated(text, from, to, table) {
  // Rewrite only relative path literals that resolve to an explicitly mapped
  // file or generated package. Dynamic URLs, public asset URLs, and arbitrary
  // server text are not modified. Retain the original quote and fragment.
  return text.replace(/(["'])(\.{1,2}\/[^"'\\\r\n]*?)\1/g,(all,quote,spec)=>{
    if(spec==="."||spec==="./"||spec==="../")return all;
    const i=spec.search(/[?#]/), suffix=i<0?"":spec.slice(i), base=i<0?spec:spec.slice(0,i);
    const target=slash.normalize(slash.join(slash.dirname(from),base));
    let dest=table.get(target.replace(/\/$/,""));
    if(!dest){
      for(const [a,b] of table)if((a.endsWith("/pkg")||a.endsWith("/render-pkg")||a.endsWith("/render-gl-pkg"))&&target.startsWith(a+"/")){dest=b+target.slice(a.length);break;}
    }
    if(!dest)return all;
    let relative=slash.relative(slash.dirname(to),dest);
    if(!relative.startsWith("."))relative="./"+relative;
    if(base.endsWith("/")&&!relative.endsWith("/"))relative+="/";
    return quote+relative+suffix+quote;
  });
}
function isTextCode(p) {return /\.(?:js|mjs|css|html)$/.test(p)&&!p.includes("/vendor/");}
const mode=process.argv[2], fromDir=process.argv[3], toDir=process.argv[4]||root;
if(!["organize","stage"].includes(mode)||!fromDir)throw Error("Usage: node scripts/browser-layout.mjs organize|stage <source-root> [destination-root]");
const registered=new Set(Object.values(mapping));
if(registered.size!==Object.keys(mapping).length)throw Error("Duplicate canonical source path");
for(const name of [...Object.keys(mapping),...registered]){
  if(name.startsWith("/")||name.split("/").some(part=>part===".."||part==="")||name.includes("\\"))throw Error("Unsafe browser layout path: "+name);
}
async function checkTrackedSources(directory){
  for(const entry of await readdir(path.join(fromDir,directory),{withFileTypes:true})){
    if(["node_modules","pkg","render-pkg","render-gl-pkg",".DS_Store"].includes(entry.name))continue;
    const relative=slash.join(directory,entry.name);
    if(entry.isDirectory())await checkTrackedSources(relative);
    else if(!registered.has(relative))throw Error("Register new source in scripts/browser-layout.json: "+relative);
  }
}
if(mode==="stage"){await checkTrackedSources("src/browser");await checkTrackedSources("tests");}

for(const [old,canonical] of Object.entries(mapping)){
  const original="web/"+old;
  const from=mode==="organize"?original:canonical,to=mode==="organize"?canonical:original;
  const source=path.join(fromDir,from),destination=path.join(toDir,to);
  let bytes=await readFile(source);
  if(isTextCode(from))bytes=Buffer.from(translated(bytes.toString("utf8"),from,to,mode==="organize"?forward:reverse));
  await mkdir(path.dirname(destination),{recursive:true});
  await writeFile(destination,bytes,{mode:(await stat(source)).mode&0o777});
}
