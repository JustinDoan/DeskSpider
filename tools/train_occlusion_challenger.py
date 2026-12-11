"""Fine-tune a desktop-selector challenger with proposal-level teacher replay."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from geometry_core import feature_matrix, iou, propose, read_sample, suppress
from train_boxes import evaluate
from visual_model import Engine, Selector

ROOT = Path(__file__).resolve().parents[1]
CORPUS = ROOT / "runs/optimization-data/occlusion"


def paths(group, split):
    return sorted((ROOT / "corpus" / group / split).glob("*/labels.json"))


def load(path, paragraphs):
    metadata = json.loads(path.read_text(encoding="utf-8-sig"))
    sample, _ = read_sample(path.with_name("screenshot.png"), metadata)
    boxes, gray = propose(sample.image, paragraphs)
    features = feature_matrix(sample.image, gray, boxes)
    return sample, boxes, features, metadata


def stacked_targets(rows, teacher, focus):
    feature_parts, target_parts, emphasized = [], [], []
    for sample, boxes, features, metadata in rows:
        score = teacher.score(features)
        target = score.copy()
        supervised = np.zeros(len(boxes), dtype=bool)
        if len(boxes) and len(sample.boxes):
            overlap = np.stack([iou(ref, boxes) for ref in sample.boxes])
            matches = overlap.argmax(axis=0)
            quality = overlap.max(axis=0)
            if focus:
                supported = quality >= .76
                supervised = supported
                # Strong box alignments are trustworthy. Unlabeled title bars,
                # controls and text keep the original detector's soft scores.
                target[supported] = .18 * score[supported]
                target[supported, 0] += .82 * .008
                target[np.flatnonzero(supported), sample.boxes[matches[supported], 4].astype(int)+1] += .82 * .992
            else:
                supported = quality >= .8
                target[supported] = .95 * score[supported]
                target[np.flatnonzero(supported), sample.boxes[matches[supported], 4].astype(int)+1] += .05
        if focus and metadata["case"] == "graphic-negative":
            l, t, r, b = metadata["rear_bounds"]
            ratio = min(960/metadata["width"], 540/metadata["height"])
            dx = (960-round(metadata["width"]*ratio))//2
            dy = (540-round(metadata["height"]*ratio))//2
            decoy = np.array([l,t,r,b])*ratio + np.array([dx,dy,dx,dy])
            focused_negative = iou(decoy, boxes) >= .78
            target[focused_negative] = .35 * score[focused_negative]
            target[focused_negative, 0] += .65
            supervised |= focused_negative
        feature_parts.append(features)
        target_parts.append(target)
        emphasized.append(supervised)
    return (torch.from_numpy(np.concatenate(feature_parts)), torch.from_numpy(np.concatenate(target_parts)),
            np.flatnonzero(np.concatenate(emphasized)))


def predictions(rows, engine):
    return [suppress(boxes, engine.score(features)) for _, boxes, features, _ in rows]


def metrics(rows, engine, threshold):
    return evaluate([row[0] for row in rows], predictions(rows, engine), threshold)


def actual(engine, labels, threshold):
    counts = Counter()
    for path in labels:
        meta = json.loads(path.read_text(encoding="utf-8-sig"))
        counts["scenes"] += 1
        result = engine.geometry(path.with_name("screenshot.png"), threshold)["labels"]
        outlines = [b for b in result if "outline" in b]
        detected = [b for b in result if b["type"] == "box"]
        counts["boxes"] += len(detected)
        counts["outlines"] += len(outlines)
        tolerance = max(6, round(max(meta["width"], meta["height"])/960*6))
        keys = ["x1", "y1", "x2", "y2"]
        def close(left, right):
            return max(abs(left[k]-right[k]) for k in keys) <= tolerance
        counts["false_outlines"] += sum(not any("outline" in truth and close(t,truth) for truth in meta["labels"])
                                         for t in outlines)
        for truth in meta["labels"]:
            if "outline" in truth:
                counts["rear_total"] += 1
                counts["rear_hits"] += any(close(b,truth) for b in outlines)
            if truth.get("id") == "foreground-panel":
                counts["front_total"] += 1
                counts["front_hits"] += any(close(b,truth) for b in detected)
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=ROOT/"runs/geometry-v6/selector.pt")
    parser.add_argument("--output", type=Path, default=ROOT/"runs/optimization-data/challenger/interpolated")
    parser.add_argument("--full-update-only", action="store_true",
                        help="Evaluate only complete optimizer updates.")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(7281)
    torch.manual_seed(7281)
    prior = Engine(args.model)
    if len(prior.members) != 1:
        parser.error("Fine-tuning requires a single desktop selector.")
    teacher, mean, std = prior.members[0]
    threshold = prior.threshold
    occlusion = sorted((CORPUS/"train").glob("*/labels.json"))
    dev_paths = [path for path in occlusion if int(path.parent.name.split("-")[0]) % 6 in (0, 3)
                 and int(path.parent.name.split("-")[0]) % 4 == 0]
    occlusion = [path for path in occlusion if path not in set(dev_paths)]
    replay_paths = paths("vision-train","train") + paths("public-web","train") + paths("robust-synthetic","train")[::8]
    dev_control_paths = paths("browser-v1","validation")[::4] + paths("detail-v1","validation")
    archive_paths = paths("public-final","validation") + paths("vision-holdout","validation") + paths("robust-dense","test")
    test_paths = sorted((CORPUS/"test").glob("*/labels.json"))

    def prepare(pool, items):
        return list(pool.map(lambda p: load(p, prior.paragraphs), items))

    with ThreadPoolExecutor(max_workers=4) as pool:
        focus_data = prepare(pool, occlusion)
        replay_data = prepare(pool, replay_paths)
        dev = prepare(pool, dev_paths)
        controls = prepare(pool, dev_control_paths)
    print("Prepared", len(focus_data), len(replay_data), len(dev), len(controls), flush=True)
    focus_x, focus_y, focus_hard = stacked_targets(focus_data, prior, True)
    replay_x, replay_y, _ = stacked_targets(replay_data, prior, False)
    focus_x = ((focus_x - mean)/std).clamp(-8,8)
    replay_x = ((replay_x - mean)/std).clamp(-8,8)

    model = Selector(mean.numel())
    model.load_state_dict(teacher.state_dict())
    # Train late layers only. Keeping the learned descriptor features fixed
    # reduces changes on real layouts that have incomplete labels.
    for module in list(model.network.children())[:4]:
        module.requires_grad_(False)
    optimizer = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad), lr=.00030, weight_decay=.001)
    challenger = Engine(args.model)
    challenger.members = [(model,mean,std)]
    dev_baseline = metrics(dev, prior, threshold)
    ctl_baseline = metrics(controls, prior, threshold)
    ranking = []
    best_rank = (-1, -float("inf"))
    best_state = None
    best_step, best_fraction = 0, 0.0
    teacher_state = teacher.state_dict()
    for step in range(1, 451):
        model.eval()  # Fine-tune the deterministic deployed network.
        a = np.r_[rng.choice(len(focus_x),192), rng.choice(focus_hard,96)]
        b = rng.choice(len(replay_x),480)
        x = torch.cat((focus_x[a], replay_x[b]))
        target = torch.cat((focus_y[a], replay_y[b]))
        loss = -(target*F.log_softmax(model(x),dim=1)).sum(1).mean()
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        optimizer.step()
        if step not in (50, 125, 250, 450):
            continue
        trained = {key:value.detach().clone() for key,value in model.state_dict().items()}
        fractions = (1.,) if args.full_update_only else (.10, .25, .50, 1.)
        for fraction in fractions:
            state = {key:base.lerp(trained[key],fraction) for key,base in teacher_state.items()}
            model.load_state_dict(state)
            dev_score = metrics(dev, challenger, threshold)
            ctl_score = metrics(controls, challenger, threshold)
            safe = all(ctl_score[key] >= ctl_baseline[key]-.015
                       for key in ("ap50","precision50","recall50","mode_accuracy_on_matches"))
            rank = (int(safe), dev_score["ap75"] + dev_score["recall50"], -fraction)
            ranking.append(dict(step=step, fraction=fraction, safe=safe, development=dev_score, controls=ctl_score))
            print(step, fraction, rank, flush=True)
            if rank > best_rank:
                best_rank = rank
                best_state = state
                best_step, best_fraction = step, fraction
        model.load_state_dict(trained)
    model.load_state_dict(best_state)
    torch.save(dict(state=best_state, mean=mean, std=std, threshold=threshold, paragraphs=prior.paragraphs),
               args.output/"selector.pt")
    with ThreadPoolExecutor(max_workers=4) as pool:
        test = prepare(pool, test_paths)
        archives = prepare(pool, archive_paths)
    overlap_test_paths = [path for path in test_paths if "overlap" in path.parent.name]
    report = dict(threshold=threshold, seed=7281, best_step=best_step, best_update_fraction=best_fraction, dev_constraint_pass=bool(best_rank[0]),
                  counts=dict(focus=len(focus_data), replay=len(replay_data), development=len(dev), controls=len(controls)),
                  development_occlusion_ids=[p.parent.name for p in dev_paths], dev_baseline=dev_baseline,
                  control_baseline=ctl_baseline, ranking=ranking)
    for name, engine in (("prior",prior),("challenger",challenger)):
        report[name] = dict(held_out=metrics(test,engine,threshold), archives=metrics(archives,engine,threshold),
                            production_overlaps=actual(engine,overlap_test_paths,threshold),
                            production_all_held_out=actual(engine,test_paths,threshold),
                            production_archives=actual(engine,archive_paths,threshold))
    (args.output/"metrics.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")


if __name__ == "__main__":
    main()
