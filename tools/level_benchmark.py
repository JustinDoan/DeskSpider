"""Compare checkpoint geometry and standable ledges on fixed, separately sourced sets."""
import argparse
import json
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np

from visual_model import Engine, SIZE, evaluate, read_sample, feature_matrix, propose, suppress


def landings(boxes, body_w, body_h):
    # A landing is indexed by the character's bottom center. Exclude headroom
    # obstructed by any solid. The implicit desktop floor is not a prediction.
    mask = np.zeros(SIZE[::-1], np.uint8)
    solid = [np.rint(box[:4]).astype(int) for box in boxes if box[4] == 0]
    half = (body_w + 1) // 2
    for x1,y1,x2,_ in solid:
        if y1 >= body_h and x2 - x1 >= body_w:
            mask[y1, x1+half:x2-half+1] = 1
    for x1,y1,x2,y2 in solid:
        mask[y1+1:y2+body_h, max(0,x1-half+1):x2+half] = 0
    return mask


def score_support(reference, prediction):
    tolerance = np.ones((9,1), np.uint8)
    return np.array([np.sum(mask * cv2.dilate(other,tolerance), dtype=np.int64)
                     for mask,other in ((reference,prediction),(prediction,reference))] +
                    [int(reference.sum()), int(prediction.sum())])


def compare(checkpoints, thresholds, final_only=False):
    engines = [Engine(path) for path in checkpoints]
    groups = defaultdict(list)
    for path in sorted(Path('dataset').glob('*/labels.json')):
        meta = json.loads(path.read_text(encoding='utf-8-sig'))
        if meta.get('reviewed'):
            groups['user_synthetic' if meta['filename'].startswith('Synthetic') else 'user_real'].append(path)
    groups['browser_unseen_templates'] = sorted(Path('corpus/browser-v1/validation').glob('*/labels.json'))
    groups['vision_apps'] = sorted(Path('corpus/vision-holdout/validation').glob('*/labels.json'))
    public_sites = sorted(Path("corpus/public-web/validation").glob("*/labels.json"))
    if public_sites:
        groups["public_sites"] = public_sites
    if final_only:
        groups = {"frozen_public_sites": sorted(Path("corpus/public-final/validation").glob("*/labels.json"))}
        if not groups["frozen_public_sites"]: raise ValueError("Final website captures are missing.")
    results = {}
    for name,paths in groups.items():
        samples, all_boxes, scores = [], [[] for _ in engines], [np.zeros(4) for _ in engines]
        for path in paths:
            data = json.loads(path.read_text(encoding='utf-8-sig'))
            sample,(ratio,_,_,w,h) = read_sample(path.with_name('screenshot.png'),data)
            samples.append(sample)
            size = np.clip(h*(960/w)/540,.77,1.28) * w/960 * ratio
            foot_size = (max(1,round(14*size)), max(1,round(21*size)))
            reference = landings(sample.boxes,*foot_size)
            descriptors = {}
            for k,engine in enumerate(engines):
                if engine.paragraphs not in descriptors:
                    props,gray = propose(sample.image,engine.paragraphs)
                    descriptors[engine.paragraphs] = props,feature_matrix(sample.image,gray,props)
                props,features = descriptors[engine.paragraphs]
                boxes = suppress(props,engine.score(features))
                all_boxes[k].append(boxes)
                scores[k] += score_support(reference,landings(boxes[boxes[:,5]>=thresholds[k]],*foot_size))
        result = {}
        for path,boxes,(rt,pt,r,p),threshold in zip(checkpoints,all_boxes,scores,thresholds):
            metrics = evaluate(samples,boxes,threshold)
            metrics.update(ledge_precision=pt/max(1,p),ledge_recall=rt/max(1,r),screens=len(samples))
            result[path.parent.name] = metrics
        results[name] = result
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoints",nargs="+",type=Path)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--final-only", action="store_true")
    parser.add_argument("--thresholds", nargs="+", type=float)
    args = parser.parse_args()
    thresholds = args.thresholds or [.75]*len(args.checkpoints)
    if len(thresholds) != len(args.checkpoints): parser.error("Provide one threshold per checkpoint")
    result = compare(args.checkpoints, thresholds, args.final_only)
    args.output.write_text(json.dumps(result,indent=2),encoding='utf-8')
    for group, models in result.items():
        for model,m in models.items():
            print(group,model,"AP50 %.3f ledge P/R %.3f/%.3f" %
                  (m["ap50"],m["ledge_precision"],m["ledge_recall"]))
