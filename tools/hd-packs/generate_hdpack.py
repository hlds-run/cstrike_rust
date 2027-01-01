#!/usr/bin/env python3
"""Offline neural enlargement of approved GoldSrc map textures, leaves original BSP/WAD unchanged.

Schema GSHDPK1. All source assets/model must be explicitly supplied by caller;
no downloads inside this generator. PNG masked / WebP opaque; hashes bind pack to source map.
Tiled image wrapping/sky clamping and binary alpha follow MIT cstrike-facelift's
upsampling design, not engine changes.
"""
from pathlib import Path
import argparse,hashlib,io,json,re,struct,time,os
import numpy as np
from PIL import Image

def sha(buf):return hashlib.sha256(buf).hexdigest()
def cstr(x):return x.split(b"\x00",1)[0].decode("ascii")
def checked_slice(b,offset,length):
    if offset < 0 or length < 0 or offset+length>len(b):raise ValueError("Malformed asset offset")
    return b[offset:offset+length]
def bsp_tex(bs):
    if struct.unpack_from("<i",bs)[0]!=30:raise ValueError("BSP30 required")
    o,n=struct.unpack_from("<ii",bs,20); block=checked_slice(bs,o,n)
    n=struct.unpack_from("<i",block)[0]
    if not 0<=n<=8192:raise ValueError("Texture count")
    for idx,at in enumerate(struct.unpack_from(f"<{n}i",block,4)):
        if at==-1:continue
        name,w,h,*mips=struct.unpack_from("<16s6I",block,at)
        yield idx,cstr(name),w,h,block[at:],mips[0]!=0
def wad_tex(wad):
    magic,n,offset=struct.unpack_from("<4sII",wad)
    if magic!=b"WAD3" or n>10000:raise ValueError("Invalid WAD3")
    result={}
    for i in range(n):
        pos,size,real,typ,comp,_,name=struct.unpack_from("<iiiBBH16s",wad,offset+i*32)
        if typ!=67 or comp!=0:continue
        result[cstr(name).casefold()]=checked_slice(wad,pos,size)
    return result
def parse_rgba(blob,name,w,h):
    n,sw,sh,m0,m1,m2,m3=struct.unpack_from("<16s6I",blob)
    if cstr(n).casefold()!=name.casefold() or (sw,sh)!=(w,h) or not (1<=w<=512 and 1<=h<=512):raise ValueError(f"mip mismatch {name}")
    pixels=np.frombuffer(checked_slice(blob,m0,w*h),dtype=np.uint8).reshape(h,w)
    pal_offset=m3+(w*h//64)
    count=struct.unpack_from("<H",blob,pal_offset)[0]
    if not 1<=count<=256:raise ValueError("palette size")
    palette=np.frombuffer(checked_slice(blob,pal_offset+2,count*3),dtype=np.uint8).reshape(count,3)
    out=np.full((h,w,4),255,dtype=np.uint8); out[...,:3]=palette[np.minimum(pixels,count-1)]
    if name.startswith("{"):
        out[pixels==255]=0
    return out

def edge_indices(n,start,size,repeat):
    x=np.arange(start,start+size)
    return x%n if repeat else x.clip(0,n-1)
def fill_alpha(rgb,opaque,repeat):
    rgb=rgb.copy(); known=opaque.copy()
    if known.all() or not known.any():return rgb
    h,w=opaque.shape
    while not known.all():
        sums=np.zeros((h,w,3),dtype=np.uint32);counts=np.zeros((h,w),dtype=np.uint32)
        for dy in (-1,0,1):
            yy=edge_indices(h,dy,h,repeat)
            for dx in (-1,0,1):
                xx=edge_indices(w,dx,w,repeat); nk=known[yy[:,None],xx]
                sums+=rgb[yy[:,None],xx].astype(np.uint32)*nk[...,None]
                counts+=nk
        newly=~known & (counts>0)
        if not newly.any():break
        rgb[newly]=(sums[newly]//counts[newly,None]).astype(np.uint8)
        known|=newly
    return rgb
def upscale_alpha(alpha,scale,repeat):
    h,w=alpha.shape
    x=(np.arange(w*scale)+.5)/scale-.5;y=(np.arange(h*scale)+.5)/scale-.5
    x0=np.floor(x).astype(np.int32);y0=np.floor(y).astype(np.int32)
    fx=x-x0;fy=y-y0
    v=lambda z,n:z%n if repeat else z.clip(0,n-1)
    a=alpha[v(y0,h)[:,None],v(x0,w)].astype(np.float32)/255
    b=alpha[v(y0,h)[:,None],v(x0+1,w)].astype(np.float32)/255
    c=alpha[v(y0+1,h)[:,None],v(x0,w)].astype(np.float32)/255
    d=alpha[v(y0+1,h)[:,None],v(x0+1,w)].astype(np.float32)/255
    return (((a*(1-fx)+b*fx)*(1-fy[:,None])+(c*(1-fx)+d*fx)*fy[:,None])>=.5).astype(np.uint8)*255
def upscale(rgba,run,repeat=True,tile=128,pad=16):
    h,w=rgba.shape[:2];opaque=rgba[...,3]!=0
    rgb=fill_alpha(rgba[...,:3],opaque,repeat)
    out=np.full((h*4,w*4,4),255,dtype=np.uint8)
    for ty in range(0,h,tile):
        for tx in range(0,w,tile):
            th,tw=min(tile,h-ty),min(tile,w-tx)
            yy=edge_indices(h,ty-pad,th+2*pad,repeat);xx=edge_indices(w,tx-pad,tw+2*pad,repeat)
            x=rgb[yy[:,None],xx].astype(np.float32)/255
            y=run(np.ascontiguousarray(x.transpose(2,0,1)[None,...]))
            if y.shape!=(1,3,x.shape[0]*4,x.shape[1]*4):raise ValueError(f"Unexpected neural output shape {y.shape}")
            z=np.round(y[0,:,pad*4:(pad+th)*4,pad*4:(pad+tw)*4].transpose(1,2,0).clip(0,1)*255).astype(np.uint8)
            out[ty*4:(ty+th)*4,tx*4:(tx+tw)*4,:3]=z
    if not opaque.all():
        out[...,3]=np.repeat(np.repeat(rgba[...,3],4,axis=0),4,axis=1)
        out[out[...,3]==0]=0
    return out

def encoded_bytes(array):
    f=io.BytesIO()
    alpha=array[...,3]
    # Preserve the exact binary alpha with PNG for masked textures. Opaque textures
    # use quality 94 WebP to reduce network traffic (AI output itself remains 4x).
    if np.any(alpha!=255):
        Image.fromarray(array).save(f,format="PNG",compress_level=4)
        return f.getvalue(),"png"
    Image.fromarray(array[:,:,:3]).save(f,format="WEBP",quality=94,method=4)
    return f.getvalue(),"webp"

def source_map(assets,mapname):
    bsp=(assets/"maps"/(mapname+".bsp")).read_bytes();wad=(assets/"maps"/(mapname+".wad")).read_bytes()
    textures=[]; wads=wad_tex(wad)
    for idx,name,w,h,body,embedded in bsp_tex(bsp):
        if name.casefold().startswith("sky") or name.casefold() in {"aaatrigger","clip","origin","null","skip","hint","black","white","nodraw"}:continue
        source=parse_rgba(body if embedded else wads[name.casefold()],name,w,h)
        # Uniform opaque images contain no detail; preserve original.
        if np.all(source==source[0,0]):continue
        textures.append((idx,name,source))
    o,l=struct.unpack_from("<ii",bsp,4)
    s=re.search(rb'"skyname"\s+"([a-zA-Z0-9_-]+)"',checked_slice(bsp,o,l))
    sky=s.group(1).decode() if s else None
    faces=[]
    if sky:
        for i,suffix in enumerate(("rt","bk","lf","ft","up","dn")):
            path=assets/"gfx"/"env"/(sky+suffix+".tga")
            pixels=path.read_bytes()
            rgba=np.array(Image.open(io.BytesIO(pixels)).convert("RGBA"));rgba[...,3]=255
            faces.append((i,sky+suffix,rgba,sha(pixels)))
    return bsp,wad,textures,sky,faces

def make_manifest(args,mapname,run):
    start=time.monotonic();bsp,wad,textures,sky,faces=source_map(args.assets,mapname)
    outdir=args.output/mapname;outdir.mkdir(parents=True,exist_ok=True)
    metadata={"version":1,"map":mapname,"bspSha256":sha(bsp),"wadSha256":sha(wad),"model":{"name":args.name,"sha256":sha(args.model.read_bytes()),"license":args.license,"source":args.source},"textures":[]}
    if not args.no_sky and faces:metadata.update(skyName=sky,sky=[])
    total=0; decoded=0
    cache_dir=args.output/".cache";cache_dir.mkdir(exist_ok=True)
    # Stream payload to disk, not a bytearray. Concurrent generation is confined to caller.
    with (outdir/"textures.bin.tmp").open("wb") as file:
        for group,items in [("textures",textures),("sky",[] if args.no_sky else faces)]:
            if args.limit>0:items=items[:args.limit] if group=="textures" else []
            for item in items:
                idx,name,src,*srcsha=item
                h,w=src.shape[:2]; key=sha(src.tobytes()+struct.pack("<II",w,h)+metadata["model"]["sha256"].encode()+group.encode()+str(args.tile).encode()+str(args.pad).encode()+b"WEBP94-PNG-NEAREST4")
                ext="png" if np.any(src[...,3]!=255) else "webp"
                cached=cache_dir/(key+"."+ext)
                if cached.exists():
                    p=cached.read_bytes();is_cached=True
                else:
                    arr=upscale(src,run,repeat=group=="textures",tile=args.tile,pad=args.pad)
                    p,ext=encoded_bytes(arr);cached.write_bytes(p);is_cached=False
                # Defensive exact image dimensions.
                with Image.open(io.BytesIO(p)) as im:
                    assert im.size==(w*4,h*4)
                entry={"index":idx,"name":name,"width":w*4,"height":h*4,"sourceWidth":w,"sourceHeight":h,"path":f"{group}/{idx}.{ext}","packOffset":total,"bytes":len(p),"sha256":sha(p)}
                if srcsha:entry["sourceSha256"]=srcsha[0]
                metadata[group].append(entry)
                file.write(p);total+=len(p);decoded+=w*h*16*4
                print(f"{mapname} {group}/{idx} {name} {w}x{h}→{w*4}x{h*4} {len(p)/1024:.0f} KiB total={total/1048576:.1f} MiB elapsed={time.monotonic()-start:.1f}s {'cache' if is_cached else ''}",flush=True)
    if total>128*1024**2 or decoded>192*1024**2:raise ValueError("HD pack memory limit")
    payload=outdir/"textures.bin"; (outdir/"textures.bin.tmp").replace(payload)
    parts=[]
    with payload.open("rb") as f:
        for i in range((total+1048575)//1048576):
            b=f.read(1048576); name=f"part-{i}.bin"; (outdir/name).write_bytes(b)
            parts.append({"path":name,"bytes":len(b),"sha256":sha(b)})
    metadata["payload"]={"parts":parts,"bytes":total,"sha256":sha(payload.read_bytes())}
    manifest=json.dumps(metadata,separators=(",",":"),ensure_ascii=True).encode()+b"\n"
    (outdir/"manifest.json").write_bytes(manifest)
    with (args.output/(mapname+".hdpack")).open("wb") as f:
        f.write(b"GSHDPK1\n"+struct.pack("<I",len(manifest))+manifest)
        with payload.open("rb") as p:
            while c:=p.read(1024*1024):f.write(c)
    print(f"DONE {mapname} count={len(metadata['textures'])} sky={len(metadata.get('sky',[]))} bytes={total} decoded={decoded} seconds={time.monotonic()-start:.2f}",flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument("--assets",type=Path,required=True);p.add_argument("--output",type=Path,required=True);p.add_argument("--maps",nargs="+",required=True);p.add_argument("--model",type=Path,required=True);p.add_argument("--name",required=True);p.add_argument("--license",required=True);p.add_argument("--source",required=True);p.add_argument("--threads",type=int,default=3);p.add_argument("--tile",type=int,default=128);p.add_argument("--pad",type=int,default=16);p.add_argument("--no-sky",action="store_true");p.add_argument("--limit",type=int,default=0);p.add_argument("--torch",action="store_true")
    args=p.parse_args()
    if args.torch:
        import torch
        from spandrel import ModelLoader
        torch.set_num_threads(args.threads)
        torch.set_num_interop_threads(1)
        descriptor=ModelLoader().load_from_file(str(args.model))
        descriptor=descriptor.eval().to("cpu")
        @torch.inference_mode()
        def run(x):return descriptor(torch.from_numpy(x)).detach().cpu().numpy()
    else:
        import onnxruntime as rt
        opts=rt.SessionOptions();opts.intra_op_num_threads=args.threads;opts.inter_op_num_threads=1
        session=rt.InferenceSession(str(args.model),sess_options=opts,providers=["CPUExecutionProvider"])
        def run(x):return session.run(None,{session.get_inputs()[0].name:x})[0]
    for name in args.maps:make_manifest(args,name,run)

if __name__=="__main__":main()
