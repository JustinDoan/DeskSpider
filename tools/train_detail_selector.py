"""Fine-tune a compatible geometry selector and freeze it before blind evaluation.

Run from the project root. Training uses only training partitions. Checkpoints and
deployment thresholds are selected on detail validation and public-web validation.
The separate evaluate command opens frozen test sets and includes the production
long-text fallback at each model's own operating point.
"""
import argparse
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import torch

from level_benchmark import landings, score_support
from train_boxes import average_precision, iou
from visual_model import (Engine, Selector, prepare, read_sample, suppress,
                          long_text_ledges, probabilities)


OUT = Path("runs/detail-labels/fit")
DETAIL = Path("corpus/detail-v1")
THRESHOLDS = (.48, .56, .64, .72, .80, .86)
BASE = {name: Path(f"runs/geometry-v{version}/selector.pt")
        for name, version in (("desktop", 6), ("web", 7))}
SEED = 9417


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2)+"\n", encoding="utf-8")


def paths(folder):
    return sorted(folder.glob("*/labels.json"))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


@dataclass
class Prepared:
    sample: object
    boxes: np.ndarray
    features: np.ndarray
    targets: np.ndarray
    long_lines: list
    mapping: tuple
    ref_ledges: np.ndarray
    foot: tuple


def extract(path, paragraphs):
    metadata = json.loads(path.read_text(encoding="utf-8-sig"))
    sample, mapping = read_sample(path.with_name("screenshot.png"), metadata)
    boxes, features, targets, _ = prepare(sample, paragraphs)
    scale, _, _, w, h = mapping
    size = np.clip(h*(960/w)/540, .77, 1.28) * w/960 * scale
    foot = max(1, round(14*size)), max(1, round(21*size))
    return Prepared(sample, boxes, features, targets, long_text_ledges(sample.image),
                    mapping, landings(sample.boxes,*foot), foot)


def subset(folder, count, rng):
    items = paths(folder)
    if len(items) > count:
        return [items[i] for i in sorted(rng.choice(len(items), count, replace=False))]
    return items


def replay_files():
    rng = np.random.default_rng(SEED)
    return (subset(Path("corpus/v3/train"), 80, rng) +
            subset(Path("corpus/browser-v1/train"), 30, rng) +
            paths(Path("corpus/public-web/train")) + paths(Path("corpus/vision-train/train")))


def postprocess(prep, raw, threshold):
    accepted = [b for b in raw if b[5]>=threshold]
    for line in prep.long_lines:
        if line[5]<threshold:
            continue
        if any(b[4]==0 and abs(b[1]-line[1])<5 and b[0]<=line[0]+9 and b[2]>=line[2]-9 for b in accepted):
            continue
        accepted.append(line)
    rendered = np.asarray(accepted, np.float32).reshape(-1,6).copy()
    # Match native-coordinate clipping and rounding used by Engine.geometry.
    ratio,dx,dy,w,h = prep.mapping
    offset = np.array([dx,dy,dx,dy])
    coords = np.rint((rendered[:,:4]-offset)/ratio).clip(0,[w,h,w,h])
    rendered[:,:4] = coords*ratio+offset
    return rendered[(coords[:,2]-coords[:,0]>=3)&(coords[:,3]-coords[:,1]>=3)]


def f1(p,r):
    return 2*p*r/max(1e-8,p+r)


def matched_stats(truth, boxes):
    """Retain the same greedy, highest-score per-image matching as training metrics."""
    used = np.zeros(len(truth), bool)
    correct_mode = 0
    for b in sorted(boxes, key=lambda b: -b[5]):
        overlaps = np.where(used, -1, iou(b,truth))
        if not len(overlaps):
            continue
        idx = overlaps.argmax()
        if overlaps[idx]>=.50:
            used[idx] = True
            correct_mode += int(b[4]==truth[idx,4])
    return used, correct_mode


def score_at_threshold(prepared, ranked, threshold):
    counts = np.zeros(9, dtype=np.int64)
    ledges = np.zeros(4, dtype=np.int64)
    for prep, raw in zip(prepared,ranked):
        selected = postprocess(prep, raw, threshold)
        truth = prep.sample.boxes
        used, modes = matched_stats(truth, selected)
        w,h = (truth[:,2:4]-truth[:,:2]).T
        small = w*h <= 32**2
        textlike = (h <= 22) & (w >= 2.8*h)
        counts += [used.sum(),len(truth),len(selected),modes,
                   (used&small).sum(),small.sum(),(used&textlike).sum(),textlike.sum(),len(prep.long_lines)]
        ledges += score_support(prep.ref_ledges,landings(selected,*prep.foot))
    hits,targets,preds,modes,sm_hits,sm_total,tx_hits,tx_total,lines = map(int,counts)
    p,r = hits/max(1,preds),hits/max(1,targets)
    lp,lr = ledges[1]/max(1,ledges[3]),ledges[0]/max(1,ledges[2])
    return dict(threshold=float(threshold), predictions=preds, hits=hits, targets=targets,
                p50=p, r50=r, f1=f1(p,r), mode_accuracy=modes/max(1,hits),
                ledge_p=lp, ledge_r=lr, ledge_f1=f1(lp,lr), small_hits=sm_hits,
                small_targets=sm_total, small_recall=sm_hits/max(1,sm_total),
                thin_wide_hits=tx_hits, thin_wide_targets=tx_total,
                thin_wide_recall=tx_hits/max(1,tx_total),fallback_candidates=lines)


def rank(engine, prepared):
    return [suppress(s.boxes,engine.score(s.features)) for s in prepared]


def tuning_score(prepared, ranked, thresholds):
    samples = [prep.sample for prep in prepared]
    ap = average_precision(samples,ranked)
    scores = [score_at_threshold(prepared,ranked,t) for t in thresholds]
    return ap, [(.45*ap + .35*m['f1'] + .20*m['ledge_f1'],m) for m in scores]


def as_engine(model, mean, std):
    class Scorer:
        def score(self, features):
            return probabilities(model,mean,std,features)
    return Scorer()


def train_set(train_prepared, focus_count, engine):
    x = np.concatenate([e.features for e in train_prepared])
    y = np.concatenate([e.targets for e in train_prepared])
    focus = np.arange(len(x)) < sum(len(e.features) for e in train_prepared[:focus_count])
    neg = y[:,0]==1
    # A portion of every negative batch consists of mistakes by the starting selector.
    # Sampling them from training-only screenshots avoids repeatedly fitting easy space.
    old_prob = np.concatenate([engine.score(e.features)[:,0] for e in train_prepared])
    pools = []
    for group in (focus, ~focus):
        negative = np.flatnonzero(neg & group)
        hard = negative[old_prob[negative] < np.quantile(old_prob[negative],.25)]
        pools.append((np.flatnonzero(~neg & group), negative, hard))
    return x,torch.from_numpy(y),pools


def batches(rng,pools,focus_fraction):
    result = []
    for (pos,neg,hard),portion in zip(pools,(focus_fraction,1-focus_fraction)):
        n = round(portion*640)
        for candidates,count in ((pos,round(.34*n)),(hard,round(.17*n)),(neg,round(.49*n))):
            result.append(rng.choice(candidates,count))
    return np.concatenate(result)


def fit(args):
    torch.set_num_threads(3)
    root = args.output
    root.mkdir(parents=True,exist_ok=True)
    detail = paths(DETAIL/"train")
    if not detail or (not args.probe and any(not any(p.parent.name.startswith(prefix) for p in detail)
                                              for prefix in ("doc-","app-","scene-"))):
        raise RuntimeError("Detailed training batches must be present before a final fit.")
    replay = replay_files()
    val_paths = paths(DETAIL/"validation")
    legacy_paths = paths(Path("corpus/public-web/validation"))
    if not val_paths or not legacy_paths: raise RuntimeError("Missing validation sources")
    print("Preparing",len(detail),"detailed and",len(replay),"replay images",flush=True)
    # Serial extraction bounds memory and avoids BLAS oversubscription.
    training = [extract(p,True) for p in [*detail,*replay]]
    valid = [extract(p,True) for p in val_paths]
    legacy = [extract(p,True) for p in legacy_paths]
    teacher = Engine(BASE['web'])
    teacher_content = torch.load(BASE['web'],map_location='cpu',weights_only=True)
    teacher_valid = [teacher.score(p.features) for p in valid]
    teacher_legacy = [teacher.score(p.features) for p in legacy]
    history = []
    best = -1
    for base, fraction in [('web',.55),('desktop',.38)]:
        torch.manual_seed(SEED)
        rng = np.random.default_rng(SEED)
        contents = torch.load(BASE[base],map_location='cpu',weights_only=True)
        model = Selector(contents['mean'].numel())
        model.load_state_dict(contents['state'])
        mean,std = contents['mean'],contents['std']
        starting = Engine(BASE[base])
        features,y,pools = train_set(training,len(detail),starting)
        x = ((torch.from_numpy(features)-mean)/std).clamp(-8,8)
        opt = torch.optim.AdamW(model.parameters(),lr=.00042,weight_decay=.003)
        for step in range(0,901):
            if step in (0,75,180,350,600,900):
                model.eval()
                scorer=as_engine(model,mean,std)
                # Evaluate the fine-tuned selector alone and with the existing web
                # selector. Averaging scores precedes the normal single NMS pass.
                sv = [scorer.score(p.features) for p in valid]
                sl = [scorer.score(p.features) for p in legacy]
                for mix in ([0.] if step == 0 and base == 'web' else [0., .5]):
                    rv = [suppress(p.boxes,(1-mix)*a+mix*b) for p,a,b in zip(valid,sv,teacher_valid)]
                    rl = [suppress(p.boxes,(1-mix)*a+mix*b) for p,a,b in zip(legacy,sl,teacher_legacy)]
                    vap,vs=tuning_score(valid,rv,THRESHOLDS)
                    lap,ls=tuning_score(legacy,rl,THRESHOLDS)
                    scores = [.8*v[0]+.2*l[0] for v,l in zip(vs,ls)]
                    k = int(np.argmax(scores))
                    row=dict(base=base,fraction=fraction,step=step,teacher_weight=mix,
                             objective=scores[k],detail_ap50=vap,detail=vs[k][1],
                             legacy_ap50=lap,legacy=ls[k][1])
                    history.append(row)
                    print(base,step,mix,*(round(float(z),3) for z in (scores[k],vap,lap,THRESHOLDS[k])),flush=True)
                    if scores[k]>best:
                        best=scores[k]; winner=row
                        adjusted=dict(state=model.state_dict(),mean=mean,std=std)
                        payload=dict(paragraphs=True,threshold=THRESHOLDS[k])
                        if mix:
                            payload["members"]=[teacher_content,adjusted]
                        else:
                            payload.update(adjusted)
                        torch.save(payload,root/"selector.pt")
                model.train()
            if step == 900: break
            indices=batches(rng,pools,fraction)
            logits = model(x[indices])
            desired = y[indices]
            loss = -(desired*torch.log_softmax(logits,1)*torch.tensor([1.,1.,1.2])).sum(1).mean()
            opt.zero_grad(set_to_none=True); loss.backward(); opt.step()
    write_json(root/"selection.json",dict(seed=SEED,probe=args.probe,trial_history=history,winner=winner,
        threshold_candidates=THRESHOLDS,
        objective="0.8 detail validation + 0.2 earlier public-web validation; each 0.45 raw AP50 + 0.35 production box F1 + 0.20 standable-ledge F1",
        train_detail=[str(p) for p in detail],train_replay=[str(p) for p in replay],
        counts=dict(detail_screens=len(detail),detail_boxes=sum(len(p.sample.boxes) for p in training[:len(detail)]),
                    replay_screens=len(replay),replay_boxes=sum(len(p.sample.boxes) for p in training[len(detail):])),
        validation=[str(p) for p in val_paths+legacy_paths],sha256=digest(root/"selector.pt")))
    print("Selected",winner["base"],winner["step"],winner["detail"]["threshold"],flush=True)


def evaluation_sets():
    groups = dict(detail_validation=paths(DETAIL/'validation'),detail_final=paths(DETAIL/'test'),
                  public_validation=paths(Path('corpus/public-web/validation')),
                  public_final=paths(Path('corpus/public-final/validation')),
                  vision_apps=paths(Path('corpus/vision-holdout/validation')),
                  browser_templates=paths(Path('corpus/browser-v1/validation')),
                  user_real=[],user_synthetic=[])
    for path in paths(Path('dataset')):
        meta=json.loads(path.read_text(encoding="utf-8-sig"))
        if meta.get("reviewed"):
            group = "user_synthetic" if meta["filename"].startswith("Synthetic") else "user_real"
            groups[group].append(path)
    return groups


def check_discord(path,models):
    if not path or not path.is_file():
        return {"available": False}
    result = {}
    truth = np.array([374,816,1610,832])
    for name,(engine,threshold) in models.items():
        result_native=engine.geometry(path,threshold)
        labels=result_native['labels']
        lines = np.array([[b['x1'],b['y1'],b['x2'],b['y2']] for b in labels if b['mode']=='solid']).reshape(-1,4)
        metric=iou(truth,lines)
        i=int(np.argmax(metric)) if len(metric) else -1
        result[name]=dict(boxes=len(labels),matched=int(i>=0 and metric[i]>=.5),
                          best_iou=float(metric[i]) if i>=0 else 0,
                          best_box=lines[i].tolist() if i>=0 else None)
    return dict(available=True,expected=truth.tolist(),models=result)


def final_evaluate(args):
    output=args.output
    config=json.loads((output/'selection.json').read_text(encoding='utf8'))
    if config['probe'] or digest(output/'selector.pt')!=config['sha256']:
        raise ValueError("Evaluation requires the frozen, final training run")
    if (output/'evaluation.json').exists() and not args.repeat:
        raise FileExistsError("Frozen evaluation already exists; use --repeat to reproduce it")
    models={'desktop_v6':(Engine(BASE['desktop']),.86),'web_v7':(Engine(BASE['web']),.65),
            'candidate':(Engine(output/'selector.pt'),config['winner']['detail']['threshold'])}
    metrics={}
    for group,files in evaluation_sets().items():
        source_entries={}
        results={}
        for name,(engine,threshold) in models.items():
            key=engine.paragraphs
            if key not in source_entries:
                source_entries[key]=[extract(path,key) for path in files]
            prepared=source_entries[key]
            samples=[p.sample for p in prepared]
            ranked=rank(engine,prepared)
            score=score_at_threshold(prepared,ranked,threshold)
            score.update(raw_ap50=average_precision(samples,ranked),raw_ap75=average_precision(samples,ranked,.75),
                         raw_solid_ap50=average_precision(samples,ranked,mode=0),
                         raw_enterable_ap50=average_precision(samples,ranked,mode=1),screens=len(files))
            score['per_source']={path.parent.name:score_at_threshold([p],[boxes],threshold)
                                 for path,p,boxes in zip(files,prepared,ranked)}
            results[name]=score
            print(group,name,"AP/F1/ledgeF1",*(round(float(score[k]),3)
                                                    for k in ('raw_ap50','f1','ledge_f1')),flush=True)
        metrics[group]=results
    write_json(output/'evaluation.json',dict(checkpoint_sha256=config['sha256'],sets=metrics,
        operating_point_postprocessing="full native rounding, image clipping and production long-text fallback",
        ap_definition="ranked selector proposals prior to confidence gate and fallback",
        small_definition="area <=1024 square pixels in the letterboxed model input",
        thin_wide_definition="height <=22 and width >= 2.8 * height in model pixels (a shape proxy)",
        discord=check_discord(args.discord,models)))


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation',choices=('fit','evaluate'))
    parser.add_argument('--output',type=Path,default=OUT)
    parser.add_argument('--discord',type=Path,help='Optional original Discord screenshot for the known sentence')
    parser.add_argument('--probe',action='store_true',help='Prototype with incomplete train families; skips test entirely')
    parser.add_argument('--repeat',action='store_true',help='Reproduce the frozen evaluation')
    args=parser.parse_args()
    (fit if args.operation=='fit' else final_evaluate)(args)
