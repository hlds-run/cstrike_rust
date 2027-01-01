/**
 * Make a small LOCAL QA prefix of an ordinary GoldSrc DEM (protocol 5, network
 * 48). Keep sign-on, complete framed records and an explicit terminator.
 * The original file is never edited. Not a general-purpose demo video editor.
 */
import fs from "node:fs/promises";
import assert from "node:assert/strict";
export function trimDemoPrefix(bytes, seconds=80) {
  assert(Number.isFinite(seconds) && seconds>0 && seconds<=600,"Expected a short positive QA duration");
  assert(bytes.length>=544 && bytes.subarray(0,6).toString()==="HLDEMO","Invalid DEM header");
  assert.equal(bytes.readInt32LE(8),5);assert.equal(bytes.readInt32LE(12),48);
  const oldDir=bytes.readInt32LE(540);assert(oldDir>=544 && oldDir+4<=bytes.length);
  const count=bytes.readInt32LE(oldDir);assert.equal(count,2,"Expected a loading section and one playback section");
  assert(oldDir+4+92*count<=bytes.length);
  const directory=Buffer.from(bytes.subarray(oldDir,oldDir+4+92*count));
  const loading=4,playback=96;
  assert.equal(directory.readInt32LE(loading),0);assert.equal(directory.readInt32LE(playback),1);
  const start=directory.readInt32LE(playback+84),length=directory.readInt32LE(playback+88);
  assert(start>=544 && length>0 && start+length<=oldDir,"Invalid playback bounds");
  const end=start+length;
  let at=start,lastTime=0,lastFrame=0,countFrames=0;
  while(at<end){
    assert(at+9<=end,"Invalid record header");
    const id=bytes[at],time=bytes.readFloatLE(at+1),frame=bytes.readInt32LE(at+5),p=at+9;
    if(id===5||time>seconds)break;
    assert(Number.isFinite(time));
    let size;
    if(id===0||id===1){assert(p+468<=end);size=468+bytes.readInt32LE(p+464);assert(size>=468);countFrames++;}
    else if(id===8){assert(p+24<=end);size=24+bytes.readInt32LE(p+4);assert(size>=24);}
    else if(id===9){assert(p+4<=end);size=4+bytes.readInt32LE(p);assert(size>=4);}
    else size=({2:0,3:64,4:32,6:84,7:8})[id];
    assert(Number.isInteger(size)&&size>=0&&p+size<=end,"Unsupported or truncated DEM record");
    lastTime=time;lastFrame=frame;at=p+size;
  }
  assert(at>start && countFrames>0,"No complete playback samples");
  const terminator=Buffer.alloc(9);terminator[0]=5;terminator.writeFloatLE(lastTime,1);terminator.writeInt32LE(lastFrame,5);
  const prefix=Buffer.from(bytes.subarray(0,at));prefix.writeInt32LE(at+9,540);
  directory.writeFloatLE(lastTime,playback+76);directory.writeInt32LE(countFrames,playback+80);directory.writeInt32LE(at+9-start,playback+88);
  return Buffer.concat([prefix,terminator,directory]);
}
if(process.argv[2]){
 const [input,output,seconds="80"]=process.argv.slice(2);
 if(!output)throw Error("Usage: node tools/diagnostics/trim-hldemo.mjs <input.dem> <new-output.dem> [seconds]");
 const trimmed=trimDemoPrefix(await fs.readFile(input),Number(seconds));
 await fs.writeFile(output,trimmed,{flag:"wx"});console.log(`Wrote ${trimmed.length} bytes to ${output}`);
}
