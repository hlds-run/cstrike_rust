import {packageRelease} from '../../scripts/package-release.mjs';
import {mkdtemp,readFile,writeFile,cp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';

const source=resolve(process.argv[2]||'web'),scratch=await mkdtemp(join(tmpdir(),'replay-release-test-'));
try {
  const built=join(scratch,'built'),out=join(scratch,'out');
  await cp(source,built,{recursive:true});
  // Model an old flat-layout release already deployed.
  await cp(built,out,{recursive:true});
  const oldApp=await readFile(join(out,'app.js'));
  const a=await packageRelease(built,out);
  const aHtml=await readFile(join(out,'index.html'),'utf8');
  assert(aHtml.includes(`./releases/${a.id}/app.js`));
  assert(aHtml.includes(`./releases/${a.id}/style.css`));
  assert.deepEqual(await packageRelease(built,out),a);
  const first=await readFile(join(out,'releases',a.id,'app.js'));
  await writeFile(join(built,'app.js'),Buffer.concat([first,Buffer.from('\n// new release\n')]));
  const b=await packageRelease(built,out);
  assert.notEqual(a.id,b.id);
  assert.deepEqual(await readFile(join(out,'app.js')),oldApp);
  assert.deepEqual(await readFile(join(out,'releases',a.id,'app.js')),first);
  assert.deepEqual(await readdir(join(out,'releases')).then(x=>x.sort()),[a.id,b.id].sort());
  await writeFile(join(out,'releases',b.id,'app.js'),'corrupt');
  await assert.rejects(packageRelease(built,out));
  console.log('PASS deterministic release, changed content changes ID, old assets preserved, collision rejected');
} finally {await rm(scratch,{recursive:true,force:true});}
