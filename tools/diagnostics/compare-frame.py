"""Compare two exact reference frames without resizing, alignment or invented data.

Use a native-client reference captured at the same map, demo tick, viewport,
gamma/brightness, camera position/angles/FOV and HUD configuration. Optional
JSON metadata files must be identical for the fields supplied in both files.
An optional mask may exclude HUD only; white pixels participate in comparison.
"""
import argparse
import json
import math
from pathlib import Path
from PIL import Image, ImageChops

p=argparse.ArgumentParser(description=__doc__)
p.add_argument("reference",type=Path)
p.add_argument("candidate",type=Path)
p.add_argument("--reference-meta",type=Path)
p.add_argument("--candidate-meta",type=Path)
p.add_argument("--mask",type=Path)
p.add_argument("--difference",type=Path)
args=p.parse_args()
a=Image.open(args.reference).convert("RGB")
b=Image.open(args.candidate).convert("RGB")
if a.size!=b.size:raise SystemExit(f"Frame sizes differ: {a.size} vs {b.size}; no comparison")
if bool(args.reference_meta)!=bool(args.candidate_meta):
    raise SystemExit("Supply both metadata files or neither")
if args.reference_meta:
    ma=json.loads(args.reference_meta.read_text());mb=json.loads(args.candidate_meta.read_text())
    for k in ("map","time","origin","angles","fov","gamma","brightness","width","height","hud","hand"):
        if k not in ma or k not in mb:raise SystemExit(f"Missing comparison metadata: {k}")
        if ma[k]!=mb[k]:raise SystemExit(f"Different capture setting: {k}: {ma[k]} != {mb[k]}")
mask=Image.open(args.mask).convert("L") if args.mask else Image.new("L",a.size,255)
if mask.size!=a.size:raise SystemExit("Mask must have the exact capture size")
diff=ImageChops.difference(a,b)
n=0;absolute=0;squared=0;bad=0;maximum=0
for rgb,m in zip(diff.getdata(),mask.getdata()):
    if not m:continue
    n+=1;absolute+=sum(rgb);squared+=sum(v*v for v in rgb);maximum=max(maximum,*rgb)
    bad+=max(rgb)>8
if not n:raise SystemExit("No compared pixels")
mse=squared/(n*3)
print(json.dumps({"dimensions":a.size,"comparedPixels":n,"mae":absolute/(n*3),
    "psnr":None if mse==0 else 10*math.log10(255**2/mse),"maxChannelError":maximum,
    "pixelsWithChannelErrorOver8":bad,"matchedCaptureMetadata":bool(args.reference_meta)},indent=2))
if args.difference:
    heat=diff.convert("L").point(lambda x:min(255,x*4))
    Image.composite(heat,Image.new("L",heat.size),mask).save(args.difference)
