"""Export the learned selector parameters for CPU inference with OpenCV and NumPy."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import torch

PROFILES = {"desktop":"geometry-v6","web":"geometry-v7","detail":"detail-labels/fit","context":"context-selector"}

def export(source,target):
    cfg=torch.load(source,map_location="cpu",weights_only=True)
    arrays={"threshold":cfg["threshold"],"paragraphs":cfg.get("paragraphs",False),
            "source_sha256":hashlib.sha256(source.read_bytes()).hexdigest()}
    context="head" in cfg
    members=cfg["teachers"] if context else cfg.get("members",[cfg])
    arrays["members"]=len(members)
    for i,member in enumerate(members):
        prefix=f"m{i}."
        for key in ("mean","std"):
            arrays[prefix+key]=member[key].detach().numpy()
        for k,v in member["state"].items():
            arrays[prefix+k]=v.detach().numpy()
    if context:
        for k,v in cfg["head"].items():
            arrays[k]=v.detach().numpy()
        for k in ("mean","std","mix","refinement"):
            arrays[k]=np.asarray(cfg[k])
    target.parent.mkdir(parents=True,exist_ok=True)
    np.savez_compressed(target,**arrays)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs",type=Path,default=Path("runs"))
    args=parser.parse_args()
    manifest={}
    for name,folder in PROFILES.items():
        source=args.runs/folder/"selector.pt"
        target=args.runs/"compact"/(name+".npz")
        export(source,target)
        manifest[name]={"checkpoint":str(source.relative_to(args.runs).as_posix()),
                        "source_sha256":hashlib.sha256(source.read_bytes()).hexdigest(),
                        "export_sha256":hashlib.sha256(target.read_bytes()).hexdigest()}
    (args.runs/"compact/manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
