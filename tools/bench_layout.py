"""Repeatable desktop geometry benchmark using local held-out screenshots."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
os.environ["OPENBLAS_NUM_THREADS"]="1"

from PIL import Image
import numpy as np
from compact_model import make_predictor
import geometry_accel


def physical(labels):
    return [{k:v for k,v in obj.items() if k!="id"} for obj in labels]


def main():
    p=argparse.ArgumentParser()
    p.add_argument("corpus",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--rounds",type=int,default=2)
    p.add_argument("--profile",default="desktop")
    p.add_argument("--threshold",type=float,default=.79)
    p.add_argument("--layouts",type=Path,help="export static scenes for eval_screens.mjs")
    args=p.parse_args()
    files=[]
    for name in ("public-final","vision-holdout","robust-synthetic","motion-v1"):
        frames=sorted((args.corpus/name/"validation").glob("*/*.png"))
        if name=="robust-synthetic":
            frames=frames[::5][:12]
        files.extend(frames)
    if not files:
        p.error("no validation frames")
    rows=[]
    layouts=[]
    model=make_predictor(Path("runs/compact"))(args.profile)
    with tempfile.TemporaryDirectory() as tmp:
        paths=[]
        for i,f in enumerate(files):
            path=Path(tmp)/f"{i}.bmp"
            with Image.open(f) as im:
                im.convert("RGB").save(path)
            paths.append(path)
        model.geometry(paths[-1],args.threshold,True)
        for repeat in range(args.rounds):
            for src,path in zip(files,paths):
                r=model.geometry(path,args.threshold,True)
                labels=physical(r["labels"])
                if args.layouts and repeat==0 and "motion-v1" not in src.parts:
                    layout=[dict(id=str(i),**{k:v for k,v in box.items() if k!="appearance"})
                            for i,box in enumerate(labels)]
                    layouts.append(dict(name=src.parent.name,width=r["width"],height=r["height"],labels=layout))
                digest=hashlib.sha256(json.dumps(labels,sort_keys=True).encode()).hexdigest()
                rows.append(dict(frame=src.relative_to(args.corpus).as_posix(),
                    ms=r["ms"],digest=digest,count=len(labels),repeat=repeat))
    for name in ["all","motion-v1","static"]:
        values=[r["ms"] for r in rows if name=="all" or
                r["frame"].startswith("motion-v1/")== (name=="motion-v1")]
        if values:
            print(name,len(values),np.round(np.percentile(values,[50,95]),2),round(np.mean(values),2))
    if args.layouts:
        args.layouts.write_text(json.dumps(layouts))
    args.output.write_text(json.dumps(dict(profile=args.profile,threshold=args.threshold,
        native=geometry_accel._library is not None,frames=rows),indent=2))


if __name__=="__main__":
    main()
