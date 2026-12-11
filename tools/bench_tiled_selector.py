"""Select a bounded two-by-two dense scan on development data, then run locked evaluations."""
import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from PIL import Image

from context_selector import ContextEngine
from tiled_selector import fitted, fuse, region_candidates
from train_context_selector import ROOT, GROUP_WEIGHTS, prepare_metrics, selection_groups
from train_detail_selector import digest, paths, score_at_threshold, write_json
from visual_model import Engine


OUT=ROOT/'dense'
CONTROL_GATES=(.20,.28,.32,.38,.44,.53)
FRACTIONS=(.58,.69)
FIELDS=('p50','r50','f1','ledge_f1','ledge_p','ledge_r','small_recall','thin_wide_recall')


def scan(files,engine,fractions):
    preps=[];frames=[];tiles={f:[] for f in fractions};times=[]
    for path in files:
        preps.append(prepare_metrics(path))
        with Image.open(path.with_name('screenshot.png')) as raw:image=raw.convert('RGB')
        sample,mapping=fitted(image)
        start=perf_counter()
        _,full=engine.process(sample)
        frames.append(full)
        elbows=[]
        for f in fractions:
            t=perf_counter();tiles[f].append(region_candidates(image,engine,f,mapping))
            elbows.append((perf_counter()-t)*1000)
        times.append([1000*(perf_counter()-start)-sum(elbows),*elbows])
    return preps,frames,tiles,np.asarray(times)


def summary(data,settings=None,gate=.53):
    metrics={}
    for group,(preps,frames,tiles,_) in data.items():
        if settings:
            gate=settings['full_gate']
            scans=[fuse(b,d,gate,settings['crop_gate'],settings['prior_weight'])
                   for b,d in zip(frames,tiles[settings['fraction']])]
        else:
            scans=frames
        score=score_at_threshold(preps,scans,gate)
        metrics[group]=score
    return metrics


def weighted(metrics):
    mass=sum(GROUP_WEIGHTS[g] for g in metrics)
    return {k:sum(GROUP_WEIGHTS[g]*m[k] for g,m in metrics.items())/mass for k in FIELDS}


def select():
    OUT.mkdir(parents=True,exist_ok=True)
    engine=ContextEngine(ROOT/'selector.pt')
    groups=selection_groups()
    # All human/app development examples plus a bounded, seeded sample of synthetic
    # validation screens. None of the three frozen final partitions are read here.
    groups['synthetic']=groups['synthetic'][:5]
    groups['browser']=groups['browser'][:4]
    dev={g:scan(files,engine,FRACTIONS) for g,files in groups.items()}
    control={str(g):weighted(summary(dev,gate=g)) for g in CONTROL_GATES}
    trials=[];best=-100
    for fraction in FRACTIONS:
        for prior in (.0,.24):
            for full_gate in (.38,.48,.53):
                for crop_gate in (.44,.56,.69,.80):
                    cfg=dict(fraction=fraction,prior_weight=prior,full_gate=full_gate,crop_gate=crop_gate)
                    # Emitted rectangles must clear the complete scan's minimum operating gate.
                    if crop_gate<full_gate: continue
                    result=weighted(summary(dev,cfg))
                    # Dense mode explicitly values small-object and instance recall, with a
                    # penalty for losing more than ~6 points of precision vs normal mode.
                    floor=control['0.53']['p50']-.06
                    objective=(.24*result['f1']+.24*result['ledge_f1']+
                               .29*result['small_recall']+.23*result['r50']-
                               2.4*max(0,floor-result['p50']))
                    trials.append(dict(config=cfg,metrics=result,objective=objective))
                    if objective>best: best=objective;winner=trials[-1]
    # A fair cheap alternative is the single-frame gate with development precision
    # nearest to that of the high-resolution scan; freeze this control now as well.
    closest=float(min(control,key=lambda k:abs(control[k]['p50']-winner['metrics']['p50'])))
    current=dict(model_sha256=digest(ROOT/'selector.pt'),config=winner['config'],
                 single_frame_gate=closest,objective=best,dev_metrics=winner['metrics'],
                 single_pass_validation=control,trial_count=len(trials),trials=trials,
                 validation_sources={g:[str(p) for p in pp] for g,pp in groups.items()})
    write_json(OUT/'selection.json',current)
    print('Frozen',winner['config'], 'cheap control',closest,winner['metrics'],flush=True)


def evaluate(args):
    frozen=json.loads((OUT/'selection.json').read_text())
    if frozen['model_sha256']!=digest(ROOT/'selector.pt'):raise RuntimeError('Context weights changed')
    if (OUT/'evaluation.json').exists() and not args.repeat:raise FileExistsError('Already evaluated')
    cfg=frozen['config']
    ones=paths(Path('corpus/robust-dense/test'))
    if len(ones)!=args.confirm_count:raise RuntimeError('Wait for the locked micro-benchmark source count')
    groups=dict(dense_lock=ones,first_lock=paths(Path('corpus/robust-v1/test')),
                confirmation=paths(Path('corpus/robust-v1/confirmation')))
    engine=ContextEngine(ROOT/'selector.pt')
    detailed=Engine(Path('runs/detail-labels/fit/selector.pt'))
    results={}
    for name,files in groups.items():
        preps,frames,tiles,timing=scan(files,engine,[cfg['fraction']])
        variants=[('balanced',frames,.53),('wide',frames,.38),
                  ('matched_dev_precision_control',frames,frozen['single_frame_gate']),
                  ('old_detail',[detailed.process(p.sample)[1] for p in preps],.56)]
        rich=[fuse(b,d,cfg['full_gate'],cfg['crop_gate'],cfg['prior_weight'])
              for b,d in zip(frames,tiles[cfg['fraction']])]
        variants.append(('tiled',rich,cfg['full_gate']))
        result={}
        for variant,ranked,gate in variants:
            metrics=score_at_threshold(preps,ranked,gate)
            metrics['per_source']={p.parent.name:score_at_threshold([q],[r],gate)
                                   for p,q,r in zip(files,preps,ranked)}
            result[variant]=metrics
            print(name,variant,*[round(float(metrics[k]),3) for k in ('p50','r50','small_recall','ledge_f1')],flush=True)
        result['decode_excluded_median_ms']=dict(full=float(np.median(timing[:,0])),full_and_tiles=float(np.median(timing.sum(1))))
        results[name]=result
    write_json(OUT/'evaluation.json',dict(settings=cfg,model_sha256=frozen['model_sha256'],sets=results))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation',choices=('select','evaluate'))
    parser.add_argument('--confirm-count',type=int)
    parser.add_argument('--repeat',action='store_true')
    args=parser.parse_args()
    select() if args.operation=='select' else evaluate(args)
