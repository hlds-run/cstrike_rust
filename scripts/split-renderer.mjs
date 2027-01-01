// Split the larger optional WebGL 2 renderer for bounded static hosting.
// Reassembly is lossless; only the selected backend's parts are fetched.
import fs from "node:fs/promises";
const root = new URL("../src/browser/render/render-gl-pkg/", import.meta.url);
const data = await fs.readFile(new URL("cstrike_web_render_bg.wasm.gz", root));
const names = [];
for(let i=0;i<data.length;i+=384*1024) {
  const name = `renderer-${names.length}.part`;
  await fs.writeFile(new URL(name, root), data.subarray(i,i+384*1024));
  names.push(name);
}
await fs.writeFile(new URL("parts.json",root), JSON.stringify(names)+"\n");
