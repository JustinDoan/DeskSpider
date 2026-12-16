"""Export collision geometry only. Keep screenshot families in their original splits."""
import json
import os
from pathlib import Path
import sys
os.environ["OPENBLAS_NUM_THREADS"]="1"
from compact_model import make_predictor

corpus=Path(sys.argv[1])
out=Path("runs/dense-web")
out.mkdir(exist_ok=True,parents=True)
model=make_predictor(Path("runs/compact"))
splits=[
    ("test",["robust-dense/test","vision-holdout/validation","public-final/validation"]),
    ("train",["vision-train/train","robust-synthetic/train","browser-v1/train","detail-v1/train"])]
if "--challenge" in sys.argv:
    splits=[("challenge",["detail-v1/test","robust-v1/test","robust-synthetic/validation","browser-v1/validation"])]
for split,groups in splits:
    rows=[]
    for group in groups:
        paths=sorted((corpus/group).glob("*/screenshot.png"))
        if split=="train":
            paths=paths[::max(1,len(paths)//48)][:48]
        elif split=="challenge":
            paths=paths[::max(1,len(paths)//12)][:12]
        for i,path in enumerate(paths):
            profile="context" if i%3==0 and split=="train" else "desktop"
            if group.startswith("robust-dense") or split=="challenge":
                profile="dense"
            threshold={"desktop":.86,"context":.53,"dense":.53}[profile]
            r=model(profile).geometry(path,threshold)
            labels=[dict(id=str(k),**{p:v for p,v in b.items() if p in
                ("type","mode","x1","x2","y1","y2","outline","sides")}) for k,b in enumerate(r["labels"])]
            rows.append(dict(name=path.parent.name,source=group,profile=profile,width=r["width"],height=r["height"],labels=labels))
        print(group,len(paths),flush=True)
    if split=="challenge":
        # Select solely by detector count, before simulating any behavior.
        rows=sorted(rows,key=lambda r:-len(r["labels"]))[:12]
    if not rows:
        raise ValueError("missing local screenshot corpus")
    (out/(split+".json")).write_text(json.dumps(rows))
    print(split,len(rows),min(len(r["labels"]) for r in rows),max(len(r["labels"]) for r in rows),flush=True)
