"""Evaluate a logistic candidate scorer for supported short text ledges."""
import argparse
from collections import Counter
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
import torch

from geometry_core import read_sample
from surface_context import expanded_features
from visual_model import Engine

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "runs/optimization-data"
SHORT_WIDTH = 60


def bounds(item):
    return tuple(item[key] for key in ("x1", "y1", "x2", "y2"))


def matches(first, second):
    a,t,c,_ = first
    x,y,r,_ = second
    # Keep the tolerance meaningful for a two- or three-character row.
    overlap = min(c,r)-max(a,x)
    return abs(t-y) <= 4 and abs(a-x) <= 8 and abs(c-r) <= 8 and overlap >= .62*max(c-a,r-x)


def occupies(point, rect):
    return rect[0] < point[0] < rect[2] and rect[1] < point[1] < rect[3]


def candidate_boxes(residual, ratio):
    out = {}
    for sign in (-1, 1):
        for level in (12, 22):
            ink = np.uint8(sign*residual > level)
            for width in (7, 11):
                joined = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((3,width), np.uint8))
                for x,y,w,h,_ in cv2.connectedComponentsWithStats(joined, connectivity=8)[2][1:]:
                    if not 10*ratio <= w <= SHORT_WIDTH*ratio or not 4 <= h <= 21:
                        continue
                    if x < 8 or y < 8 or x+w+8 >= ink.shape[1] or y+h+8 >= ink.shape[0]:
                        continue
                    key = tuple(map(int,(x,y,x+w,y+h)))
                    out.setdefault(key, sign)
    return out


def generate(path, engine):
    sample, (ratio,dx,dy,width,height) = read_sample(path)
    gray = cv2.cvtColor(sample.image,cv2.COLOR_RGB2GRAY)
    residual = gray.astype(np.int16)-cv2.medianBlur(gray,11)
    baseline = [bounds(p) for p in engine.geometry(path,.86)["labels"] if p["type"]=="floor"]
    boxes = [(np.array(bounds(p))*ratio+[dx,dy,dx,dy],p["confidence"])
             for p in engine.geometry(path,.72,refine=False)["labels"] if p["mode"]=="solid"]
    candidates = candidate_boxes(residual,ratio)
    candidate_positions = np.asarray(list(candidates))
    box_positions = np.asarray([box for box,_ in boxes])
    box_scores = np.asarray([score for _,score in boxes])
    items = []
    for (x,y,r,b), sign in candidates.items():
        native = tuple(round((v-o)/ratio) for v,o in zip((x,y,r,b),(dx,dy,dx,dy)))
        if not (0 <= native[0] < native[2] <= width and 0 <= native[1] < native[3] <= height):
            continue
        if any(matches(native, floor) for floor in baseline):
            continue
        region = sign*residual[y:b,x:r]
        ink = np.uint8(region>12)
        h,w = ink.shape
        glyphs = cv2.connectedComponentsWithStats(ink, connectivity=8)[2][1:]
        glyphs = glyphs[glyphs[:,3]>=max(2,.42*h)]
        if len(glyphs)<2 or not .11 < ink.mean() < .78:
            continue
        ring = np.concatenate((residual[y:b,x-7:x-2].ravel(),residual[y:b,r+2:r+7].ravel()))
        distance,confidence = 25.,0.
        if len(box_positions):
            distances = np.max(abs(box_positions-(x,y,r,b)),axis=1)
            distance = distances.min()
            confidence = box_scores[distances==distance].max()
        x_offset = abs(candidate_positions[:,0]-x)
        y_offset = abs(candidate_positions[:,1]-y)
        nearby = np.count_nonzero((3 <= y_offset) & (y_offset <= 36) & (x_offset < 70))
        aligned = np.count_nonzero((6 <= y_offset) & (y_offset <= 36) & (x_offset < 5))
        features = [w,h,w/h,ink.mean(),np.count_nonzero(np.diff(ink,axis=1))/ink.size, np.any(ink,axis=0).mean(),
                    len(glyphs),np.std(glyphs[:,3])/h,np.std(glyphs[:,2])/h,*np.percentile(region,[70,90])/255,
                    np.mean(abs(ring)>12),min(distance,25),confidence,min(nearby,20),min(aligned,6),
                    native[0]/width,native[1]/height]
        items.append((native, np.r_[features,expanded_features(gray,(x,y,r,b))]))
    return baseline, items


def load(name, engine):
    if name == "archive":
        root = ROOT / "corpus/public-final/validation"
    else:
        category, split = name.split("/")
        root = DATA / category / split
    scenes = []
    for path in sorted(root.glob("*/screenshot.png")):
        meta = json.loads(path.with_name("labels.json").read_text())
        if name.startswith("media/") and meta["variant"] != "preview":
            continue
        baseline, candidates = generate(path,engine)
        rows = [bounds(b) for b in meta.get("text_rows",[])]
        short = [b for b in rows if b[2]-b[0] < SHORT_WIDTH]
        media = [tuple(meta["preview_bounds"])] if "preview_bounds" in meta else [
            bounds(b) for b in meta.get("labels",[]) if b.get("kind")=="media"]
        scenes.append(dict(path=path, family=meta["family"], short=short, rows=rows,
                           media=media, baseline=baseline, candidates=candidates))
    return scenes


def fit(scenes):
    pairs = [(features, any(matches(box,row) for row in scene["short"]))
             for scene in scenes for box,features in scene["candidates"]]
    x,y = zip(*pairs)
    return make_pipeline(StandardScaler(),LogisticRegression(C=.2,max_iter=2000)).fit(x,y)


def predictions(model, scene):
    items = scene["candidates"]
    if not items:
        return []
    scores = model.predict_proba([features for _,features in items])[:,1]
    return sorted(zip((box for box,_ in items),scores),key=lambda pair:-pair[1])


def evaluate(scored_scenes, threshold, *, archived=False):
    counts = Counter(scenes=0, short_rows=0, baseline_short_hits=0, predictions=0, media_false=0, unmatched=0, combined_short_hits=0)
    extras = []
    for scene, scored in scored_scenes:
        counts["scenes"] += 1
        counts["short_rows"] += len(scene["short"])
        counts["baseline_short_hits"] += sum(any(matches(f,b) for f in scene["baseline"]) for b in scene["short"])
        accepted = []
        for box,score in scored:
            if score < threshold:
                break
            if any(matches(box,b) for b in accepted):
                continue
            accepted.append(box)
            x,y,r,b = box
            is_media = any(occupies(((x+r)/2,(y+b)/2), area) for area in scene["media"])
            match = any(matches(box,b) for b in scene["rows"])
            counts["predictions"] += 1
            counts["media_false"] += bool(is_media)
            if not match and not archived:
                counts["unmatched"] += 1
            if not match:
                extras.append({"scene":str(scene["path"].relative_to(ROOT)), "bounds":box,
                               "probability":round(float(score),4),"media":is_media})
        combined = [*scene["baseline"], *accepted]
        counts["combined_short_hits"] += sum(any(matches(f,b) for f in combined) for b in scene["short"])
    return dict(counts), extras


def montage(path, examples):
    sheet = Image.new("RGB",(1152,max(70,((len(examples)+5)//6)*77)),"#242424")
    draw=ImageDraw.Draw(sheet)
    for index, item in enumerate(examples):
        source=ROOT/item["scene"]
        x,y,r,b=item["bounds"]
        left,top=max(0,x-12),max(0,y-9)
        with Image.open(source) as image:
            part=image.crop((left,top,r+12,b+9))
            part=part.resize((part.width*2,part.height*2))
        ox,oy=(index%6)*192,(index//6)*77
        sheet.paste(part,(ox,oy+14))
        draw.text((ox,oy),f"{index} {source.parent.name[:15]} {item['probability']:.2f}",fill="white")
    sheet.save(path)


def run(output):
    cv2.setNumThreads(1)
    torch.set_num_threads(2)
    engine = Engine(ROOT/"runs/geometry-v6/selector.pt")
    train = load("text/train", engine)
    media = load("media/train", engine)
    model = fit(train+media)
    oof = []
    for family in sorted({scene["family"] for scene in train}):
        fold = fit(media+[scene for scene in train if scene["family"]!=family])
        oof.extend((scene,predictions(fold,scene)) for scene in train if scene["family"]==family)
    media_train_scored = [(scene,predictions(model,scene)) for scene in media]
    sweep = []
    for threshold in (.50,.60,.70,.75,.80,.85,.90,.93,.95,.97,.99):
        text_score,_=evaluate(oof,threshold)
        media_score,_=evaluate(media_train_scored,threshold)
        sweep.append(dict(threshold=threshold,text=text_score,media_train=media_score))
    choices = [row for row in sweep if row["text"].get("predictions",0) >= 4 and
               row["text"]["unmatched"]/row["text"]["predictions"] <= .05 and not row["media_train"].get("media_false",0)]
    recommended_threshold = choices[0]["threshold"] if choices else None
    threshold = recommended_threshold or .90
    report = {"split_protocol":"Logistic fit on synthetic text train and preview media train. Text thresholds are selected on leave-one-layout-family-out train scores. Media train guard is in-sample. Test layout families and archive do not enter model fit or threshold selection.",
              "context":"Earlier held-out text benchmarks already influenced the short-row goal and feature planning.",
              "threshold":threshold, "cleared_calibration":recommended_threshold is not None,"sweep":sweep}
    print(json.dumps({"threshold":threshold,"cleared_calibration":recommended_threshold is not None,"sweep":sweep}),flush=True)
    for key in ("text/test","media/test","archive"):
        scenes = load(key,engine)
        score,extras = evaluate([(scene,predictions(model,scene)) for scene in scenes],threshold,archived=key=="archive")
        report[key]={"counts":score,"nonmatching_candidates":extras}
        label=key.replace("/","-")
        montage(output/f"{label}.png",extras)
    (output/"results.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({key:value for key,value in report.items() if key!="sweep" and key not in ("archive","text/test","media/test")}))
    print(json.dumps({key:report[key]["counts"] for key in ("text/test","media/test","archive")}))


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,default=DATA/"text-short-experiment")
    output=parser.parse_args().out
    output.mkdir(parents=True,exist_ok=True)
    run(output)
