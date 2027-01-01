#!/usr/bin/env python3
import argparse,struct,json,hashlib,io
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw
from generate_hdpack import source_map,sha

def test_pack(assets, root, name):
    bs,wad,source,sky,faces=source_map(assets,name)
    mp=root/name; manifest=(mp/"manifest.json").read_bytes()
    m=json.loads(manifest); assert m["version"]==1 and m["map"]==name and m["bspSha256"]==sha(bs) and m["wadSha256"]==sha(wad)
    p=m["payload"]
    chunks=[]
    for i,chunk in enumerate(p["parts"]):
        assert chunk["path"]==f"part-{i}.bin" and chunk["bytes"]<=1048576
        data=(mp/chunk["path"]).read_bytes();assert len(data)==chunk["bytes"] and sha(data)==chunk["sha256"];chunks.append(data)
    payload=b"".join(chunks); assert len(payload)==p["bytes"] and sha(payload)==p["sha256"]
    if (mp/"textures.bin").exists():assert (mp/"textures.bin").read_bytes()==payload
    local=(root/(name+".hdpack")).read_bytes(); assert local[:8]==b"GSHDPK1\n"; n=struct.unpack_from("<I",local,8)[0];assert local[12:12+n]==manifest and local[12+n:]==payload
    coverage=0;decoded=0;rp=0;mask=0;max_channel_shift=0;paired=[]
    for group,items in [("textures",source),("sky",faces)]:
        expected={i:(n,a,s) for i,n,a,*s in items}
        assert len(expected)==len(m[group]),(group,len(expected),len(m[group]))
        for e in m[group]:
            n,a,s=expected.pop(e["index"]);assert n==e["name"]
            assert (e["sourceWidth"],e["sourceHeight"])==(a.shape[1],a.shape[0])
            assert (e["width"],e["height"])==(a.shape[1]*4,a.shape[0]*4)
            assert e["path"] in [f"{group}/{e['index']}.png",f"{group}/{e['index']}.webp"]
            assert e["packOffset"]==rp
            data=payload[rp:rp+e["bytes"]];assert sha(data)==e["sha256"]
            img=Image.open(io.BytesIO(data)); assert img.size==(e["width"],e["height"])
            y=np.array(img.convert("RGBA"));assert y.shape[:2]==(a.shape[0]*4,a.shape[1]*4)
            expected_alpha=np.repeat(np.repeat(a[...,3],4,axis=0),4,axis=1)
            assert np.array_equal(expected_alpha,y[...,3]),(n,"alpha mismatch")
            if np.any(expected_alpha!=255):mask+=1;assert img.format=="PNG"
            else:assert img.format=="WEBP"
            if s:assert e["sourceSha256"]==s[0]
            rp+=len(data);decoded+=y.nbytes;coverage+=1
            near=np.array(Image.fromarray(y).resize((a.shape[1],a.shape[0]),Image.Resampling.BOX))
            rgb=a[...,3]>0;shift=np.abs(near[...,:3].astype(float)[rgb]-a[...,:3].astype(float)[rgb]).mean()
            max_channel_shift=max(max_channel_shift,shift)
            paired.append((n,a,y,float(shift),len(data),group))
    assert rp==len(payload) and decoded<=192*1024**2
    print(name,"OK",coverage,"entries,",mask,"masked exact alpha,",len(chunks),"chunks,",len(payload),"bytes,",decoded,"decoded bytes; max average channel delta after downsampling",max_channel_shift)
    # Representative texture comparison: before nearest enlargement vs real model output.
    selected=sorted([x for x in paired if x[5]=="textures"],key=lambda x:x[4],reverse=True)[:5]
    masked=[x for x in paired if np.any(x[1][...,3]==0)]
    if masked:selected[-1]=masked[0]
    selected.append(next(x for x in paired if x[5]=="sky"))
    canvas=Image.new("RGB",(960,len(selected)*228+30),(20,23,29));d=ImageDraw.Draw(canvas);d.text((20,8),f"{name}: stock above original palette 4x nearest (left) vs neural 4x (right)",fill="white")
    for row,(n,a,y,shift,size,group) in enumerate(selected):
        yy=row*228+30
        for col,img in enumerate([Image.fromarray(a).resize((a.shape[1]*4,a.shape[0]*4),Image.Resampling.NEAREST),Image.fromarray(y)]):
            img.thumbnail((450,200), Image.Resampling.LANCZOS)
            bg=Image.new("RGBA",img.size,(61,61,61,255));bg.alpha_composite(img.convert("RGBA"));canvas.paste(bg.convert("RGB"),(20+col*470,yy+22))
        d.text((20,yy),f"{n} {a.shape[1]}×{a.shape[0]} → {y.shape[1]}×{y.shape[0]}  · mean color delta {shift:.1f}",fill="white")
    canvas.save(root/(name+"-compare.jpg"),quality=96)

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--assets",type=Path,required=True);p.add_argument("--root",type=Path,required=True);p.add_argument("maps",nargs="+");a=p.parse_args()
    for name in a.maps:test_pack(a.assets,a.root,name)
