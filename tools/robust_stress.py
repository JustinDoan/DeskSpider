"""Compare geometry and traversable ledges under paired, deterministic display transforms.

Run from the project root. All scores use a common coordinate system: an original
screenshot fitted in 960x540. DPI here means changing capture raster density
while preserving layout. This does not simulate applications reflowing their UI.
"""
import argparse
import hashlib
import io
import json
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from context_selector import ContextEngine
from level_benchmark import landings, score_support
from train_boxes import Sample, evaluate, match
from visual_model import Engine, MODES, SIZE


MODELS = {
    "desktop": ("runs/geometry-v6/selector.pt", .86),
    "web": ("runs/geometry-v7/selector.pt", .65),
    "detail": ("runs/detail-labels/fit/selector.pt", .56),
}
GROUPS = {
    "detail_validation": Path("corpus/detail-v1/validation"),
    "public_validation": Path("corpus/public-web/validation"),
}
VARIANTS = {
    "clean": (1., False, False),
    "raster_075": (.75, False, False),
    "raster_125": (1.25, False, False),
    "contrast_tint": (1., True, False),
    "jpeg_65": (1., False, True),
    "raster_075_tint_jpeg": (.75, True, True),
}


def image_variant(original, scale, tinted, compressed):
    width,height = original.size
    size = (round(width*scale), round(height*scale))
    image = original.resize(size, Image.Resampling.LANCZOS) if size != original.size else original
    if tinted:
        values = np.asarray(image,dtype=np.float32)
        # Mild lower contrast and warm shift, centered around mid gray.
        values = (values-127.5)*.88 + 127.5 + np.array([5.,1.,-5.])
        image = Image.fromarray(np.rint(values).clip(0,255).astype(np.uint8))
    if compressed:
        buffer = io.BytesIO()
        image.save(buffer,format="JPEG",quality=65,subsampling=2)
        buffer.seek(0)
        with Image.open(buffer) as decoded:
            image = decoded.convert("RGB")
    return image


def array_from_labels(labels, scores=False):
    coords = [[b["x1"],b["y1"],b["x2"],b["y2"],MODES.index(b["mode"])]
              + ([b["confidence"]] if scores else []) for b in labels if b["type"]=="box"]
    return np.asarray(coords,dtype=np.float64).reshape(-1,6 if scores else 5)


def common_space(boxes, original_size, transformed_size):
    """Undo raster scaling exactly, then fit original dimensions into common pixels."""
    ow,oh = original_size
    tw,th = transformed_size
    ratio = min(SIZE[0]/ow, SIZE[1]/oh)
    dx = (SIZE[0]-round(ow*ratio))//2
    dy = (SIZE[1]-round(oh*ratio))//2
    result = boxes.copy()
    result[:,:4] *= np.array([ow/tw,oh/th,ow/tw,oh/th])*ratio
    result[:,:4] += [dx,dy,dx,dy]
    return result.astype(np.float32)


def ledge_metrics(tally):
    ref_hit,pred_hit,ref_total,pred_total = map(int,tally)
    precision = pred_hit/max(1,pred_total)
    recall = ref_hit/max(1,ref_total)
    return dict(precision=precision,recall=recall,f1=2*precision*recall/max(1e-12,precision+recall),
                reference_pixels=ref_total,predicted_pixels=pred_total)


def typed_stability(clean, current):
    # One-to-one IoU>=.5 and identical material. Match current predictions in score order.
    pseudo = [Sample("",None,boxes[:,:5]) for boxes in clean]
    hits = sum(int(match(pseudo,current,mode=mode)[1].sum()) for mode in (0,1))
    n_clean = sum(map(len,clean))
    n_current = sum(map(len,current))
    return dict(matched=hits,clean_boxes=n_clean,altered_boxes=n_current,
                f1=2*hits/max(1,n_clean+n_current))


def summarize(rows):
    threshold=rows[0]["threshold"]
    truth = [Sample(row["name"],None,row["truth"]) for row in rows]
    all_boxes=[row["boxes"] for row in rows]
    boxes=[b[b[:,5]>=threshold] for b in all_boxes]
    clean=[row["clean"] for row in rows]
    quality=np.zeros(4,dtype=np.int64)
    stable=np.zeros(4,dtype=np.int64)
    for row,pred,before in zip(rows,boxes,clean):
        body=row["foot"]
        mask=landings(pred,*body)
        quality+=score_support(landings(row["truth"],*body),mask)
        stable+=score_support(landings(before,*body),mask)
    return dict(boxes=evaluate(truth,all_boxes,threshold),
                ledges=ledge_metrics(quality),box_stability=typed_stability(clean,boxes),
                ledge_stability=ledge_metrics(stable))


def screen_groups(split):
    if split=="development":
        return {group:sorted(folder.glob("*/labels.json")) for group,folder in GROUPS.items()}
    folder=Path("corpus/robust-v1/confirmation")
    manifest=json.loads(Path("runs/robust-v1/labels/confirmation/locked.json").read_text())
    groups={"native_editors":[], "websites":[]}
    for screen,source in manifest["sources"].items():
        labels=folder/screen/"labels.json"
        for path,key in ((labels,"json_sha256"),(labels.with_name("screenshot.png"),"png_sha256")):
            if hashlib.sha256(path.read_bytes()).hexdigest()!=source[key]:
                raise ValueError(f"Locked source changed: {path}")
        groups["native_editors" if source["native"] else "websites"].append(labels)
    return groups


def measure(name, engine, checkpoint, threshold, split):
    groups=screen_groups(split)
    grouped={variant:[] for variant in VARIANTS}
    sources=[]
    with tempfile.TemporaryDirectory(prefix="pip-display-stress-") as tmp:
        frame=Path(tmp)/"frame.png"
        for group,paths in groups.items():
            if not paths: raise ValueError(f"Missing sources in {group}")
            for path in paths:
                meta=json.loads(path.read_text(encoding="utf-8-sig"))
                if any(b.get("type")!="box" or (b.get("mode")=="enterable" and b.get("sides"))
                       for b in meta["labels"]):
                    raise ValueError(f"Unsupported geometry in validation screen {path}")
                with Image.open(path.with_name("screenshot.png")) as source:
                    original=source.convert("RGB")
                ow,oh=original.size
                assert original.size==(meta["width"],meta["height"])
                assert meta["labels"]
                native_truth=array_from_labels(meta["labels"])
                canonical_truth=common_space(native_truth,original.size,original.size)
                ratio = min(SIZE[0]/ow,SIZE[1]/oh)
                body_units=np.clip(oh*(960/ow)/540,.77,1.28)*ow/960*ratio
                foot=(max(1,round(14*body_units)),max(1,round(21*body_units)))
                sources.append({"set":group,"screen":path.parent.name,"boxes":len(native_truth)})
                clean=None
                for variant,spec in VARIANTS.items():
                    image=image_variant(original,*spec)
                    tw,th=image.size
                    transformed_truth=native_truth.copy()
                    transformed_truth[:,:4]*=[tw/ow,th/oh,tw/ow,th/oh]
                    truth=common_space(transformed_truth,original.size,image.size)
                    assert np.allclose(truth,canonical_truth,atol=1e-4)
                    image.save(frame,compress_level=1)
                    response=engine.geometry(frame,0.)
                    assert (response["width"],response["height"])==image.size
                    raw=array_from_labels(response["labels"],scores=True)
                    boxes=common_space(raw,original.size,image.size)
                    if variant=="clean":clean=boxes[boxes[:,5]>=threshold]
                    grouped[variant].append(dict(group=group,name=path.parent.name,threshold=threshold,
                                                 truth=truth,boxes=boxes,foot=foot,clean=clean))
    details={}
    for variant,rows in grouped.items():
        details[variant]=dict(total=summarize(rows),groups={
            group:summarize([r for r in rows if r["group"]==group]) for group in groups},
            screens={r["name"]:summarize([r]) for r in rows})
    return dict(model=name,split=split,checkpoint=str(checkpoint),sha256=hashlib.sha256(checkpoint.read_bytes()).hexdigest(),
                threshold=threshold,sources=sources,variants=details)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models",nargs="+",choices=[*MODELS,"context","challenger"],default=list(MODELS))
    parser.add_argument("--context-checkpoint",type=Path,default=Path("runs/context-selector/selector.pt"))
    parser.add_argument("--challenger-checkpoint",type=Path)
    parser.add_argument("--split",choices=["development","confirmation"],default="development")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    output=args.output or Path("runs/robust-v1/stress")
    if not args.output and args.split=="confirmation":
        output=output/"confirmation"
    output.mkdir(parents=True,exist_ok=True)
    for name in args.models:
        if name in ("context","challenger"):
            checkpoint=args.context_checkpoint if name=="context" else args.challenger_checkpoint
            if checkpoint is None:
                parser.error("--challenger-checkpoint is required for --models challenger")
            engine=ContextEngine(checkpoint)
            threshold=float(engine.threshold)
        else:
            path,threshold=MODELS[name]
            checkpoint=Path(path)
            engine=Engine(checkpoint)
        print(f"Measuring {name} at {threshold:.4f}",flush=True)
        result=measure(name,engine,checkpoint,threshold,args.split)
        (output/(name+".json")).write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
        for variant,data in result["variants"].items():
            total=data["total"]
            print(variant,"AP50 %.3f ledge F1 %.3f stable box/ledge %.3f/%.3f" % (
                total["boxes"]["ap50"],total["ledges"]["f1"],total["box_stability"]["f1"],
                total["ledge_stability"]["f1"]),flush=True)


if __name__=="__main__":
    main()
