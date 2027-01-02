import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const runtime = [
  'app.js','replay-loading.js','replay-archive-import.js','goldsrc-asset-resolver.js','replay-map-archive.js','replay-map-archive-worker.js','style.css','worker.js','render-worker.js','view3d.js','replay-upload.js','replay-hd-textures.js',
  'replay-photo-mode.js','replay-photo-velocity.js','replay-camera-path-overlay.js','replay-timeline-menu.js','replay-photo-keyframes.js','replay-photo-optics.js','replay-photo-gif.js','replay-photo-gif-worker.js','replay-photo-video-worker.js','replay-photo-audio.js','vendor/mediabunny.min.mjs','vendor/mediabunny.LICENSE.md','vendor/mediabunny-aac-encoder.min.mjs','vendor/mediabunny-aac-encoder.LICENSE.md','vendor/aac-ffmpeg.LGPL.txt','vendor/aac-ffmpeg.LICENSE.md','vendor/mediabunny.NOTICE.md','vendor/gifenc.js','vendor/gifenc.LICENSE.md','replay-audio.js','replay-director.js','replay-examples.js','replay-hud.js',
  'replay-inspector.js','replay-overlays.js','replay-protocol-fields.js',
  'replay-radar.js','replay-aim-history.js','replay-hltv-recoil.js','replay-hltv-recoil-overlay.js','replay-vector-overview.js','replay-overview-details.js','replay-buy-zones.js','replay-sound-radar.js','replay-sound-esp.js','replay-resource-inspector.js','replay-snapshot-inspector.js','replay-recorded-settings.js','replay-player-actions.js','replay-pov-analysis.js','replay-demo-metadata.js',
  'replay-ui.js','replay-shortcuts.js','replay-fastcup-adr.js','replay-layout.js','replay-review-loop.js','replay-bookmarks.js','replay-sound-evidence.js','replay-aim-telemetry.js','replay-visibility-history.js','replay-context-menu.js','replay-review-geometry.js','replay-movement.js','replay-movement-fog.js','replay-jump-stats.js','replay-jump-inspector.js','replay-movement-techniques.js','replay-measurement.js','replay-performance.js','replay-wake-lock.js','replay-rotation-fullscreen.js','replay-review-moments.js','replay-review-export.js','replay-time.js','replay-free-camera.js','replay-viewport-zoom.js','replay-map-viewport.js','replay-messages.js','replay-weapon-icons.svg','pkg/cstrike_web.js','pkg/cstrike_web_bg.wasm',
  'render-pkg/cstrike_web_render.js','render-pkg/cstrike_web_render_bg.wasm.gz',
  'render-gl-pkg/cstrike_web_render.js','render-gl-pkg/parts.json',
];

export async function packageRelease(input, output) {
  input=resolve(input);output=resolve(output);
  if(input===output) throw Error('Use separate source and deployment directories');
  const parts=JSON.parse(await readFile(join(input,'render-gl-pkg/parts.json'),'utf8'));
  if(!Array.isArray(parts)||!parts.length||parts.length>8||new Set(parts).size!==parts.length||
      parts.some((p,i)=>p!==`renderer-${i}.part`)) throw Error('Invalid WebGL renderer manifest');
  const paths=[...runtime,...parts.map(p=>'render-gl-pkg/'+p),'index.html'].sort();
  const files=new Map(await Promise.all(paths.map(async p=>[p,await readFile(join(input,p))])));
  const hash=createHash('sha256');
  for(const [path,bytes] of files) {
    // Length-prefixed content and filename make file boundaries unambiguous.
    hash.update(JSON.stringify([path,bytes.length])+'\n').update(bytes);
  }
  const id=hash.digest('hex').slice(0,24),folder=join(output,'releases',id);
  const template=files.get('index.html').toString('utf8');
  if(!template.includes('href="../src/browser/styles/style.css"')||!template.includes('src="../src/browser/app.js"'))
    throw Error('Expected the unversioned application HTML template');
  const html=template.replace('href="../src/browser/styles/style.css"',`href="./releases/${id}/style.css"`)
    .replace('src="../src/browser/app.js"',`src="./releases/${id}/app.js"`);
  // Never overwrite an existing content-addressed asset with different bytes.
  // Leave older releases and legacy flat files intact for cached HTML and tabs.
  for(const [path,bytes] of files) {
    if(path==='index.html') continue;
    const dest=join(folder,path);
    await mkdir(dirname(dest),{recursive:true});
    try {await writeFile(dest,bytes,{flag:'wx'});}
    catch(e){if(e.code!=='EEXIST'||!(await readFile(dest)).equals(bytes))throw e;}
  }
  await writeFile(join(output,'index.html'),html);
  return {id,files:files.size-1};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const output=process.argv[2];if(!output)throw Error('Usage: node package-release.mjs <deploy-directory> [built-web-directory]');
  const source=process.argv[3]||dirname(fileURLToPath(import.meta.url));
  console.log(await packageRelease(source,output));
}
