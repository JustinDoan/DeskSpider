"""Run the shipping website detector on rendered sequences and attach evaluation identities."""
import argparse
import json
from pathlib import Path

from visual_model import Engine


def identify(boxes, truth):
    # Ground truth only scores the predictions. It is never passed to the detector or tracker.
    matches=[]
    for i,box in enumerate(boxes):
        for label in truth:
            if box["mode"] != label["mode"]:
                continue
            overlap = max(0,min(box["x2"],label["x2"])-max(box["x1"],label["x1"])) * max(0,min(box["y2"],label["y2"])-max(box["y1"],label["y1"]))
            area = sum((r["x2"]-r["x1"])*(r["y2"]-r["y1"]) for r in (box,label))
            score = overlap/(area-overlap)
            if score >= .55: matches.append((score,i,label["key"]))
    used=set()
    for _,index,key in sorted(matches,reverse=True):
        if "truth" not in boxes[index] and key not in used:
            boxes[index]["truth"]=key
            used.add(key)


def extract(root, output, model, threshold, validation_only):
    engine=Engine(model)
    clips=[]
    for meta in sorted(root.glob("*/*/sequence.json")):
        if validation_only and meta.parent.parent.name!="validation": continue
        frames=[]
        for entry in json.loads(meta.read_text()):
            result=engine.geometry(meta.parent/entry["image"],threshold-.07,True)
            identify(result["labels"],entry["labels"])
            frames.append(dict(proposals=result["labels"],objects=entry["labels"],image=entry["image"]))
        clips.append(dict(name=meta.parent.name,split=meta.parent.parent.name,threshold=threshold,width=result["width"],frames=frames))
    if not clips: raise ValueError("Render the sequences first.")
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(clips),encoding="utf-8")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,default=Path("corpus/motion-v1"))
    parser.add_argument("--model",type=Path,default=Path("runs/geometry-v7/selector.pt"))
    parser.add_argument("--output",type=Path,default=Path("runs/motion-v1/predictions.json"))
    parser.add_argument("--threshold",type=float,default=.65)
    parser.add_argument("--validation-only",action="store_true")
    args=parser.parse_args()
    extract(args.root,args.output,args.model,args.threshold,args.validation_only)
