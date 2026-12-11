"""Train and evaluate a contextual geometry selector against frozen, public-screen splits.

From the project root:
  python -B tools/train_context_selector.py fit
  python -B tools/train_context_selector.py evaluate --discord path/to/original.png
"""
import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
from time import perf_counter

import numpy as np
import torch
from torch.nn import functional as F

from context_selector import (ContextHead, ContextEngine, context_inputs, refine_boxes,
                              unpack)
from train_detail_selector import (BASE, Prepared, check_discord, digest, evaluation_sets, f1,
                                    paths, score_at_threshold, subset, write_json)
from train_boxes import average_precision, iou
from visual_model import (Engine, feature_matrix, long_text_ledges, propose, read_sample,
                          suppress)
from level_benchmark import landings


ROOT=Path('runs/context-selector')
CACHE=ROOT/'features-v1'
FINAL=Path('corpus/robust-v1/test')
DETAIL_MODEL=Path('runs/detail-labels/fit/selector.pt')
SEED=31451
STEPS=(90,240,520,900)
GATES=(.53,.63,.72,.80,.86)
GROUP_WEIGHTS=dict(detail=.30,public=.26,apps=.30,browser=.07,synthetic=.07)


@dataclass
class Record:
    boxes: np.ndarray
    rich: np.ndarray
    prior: np.ndarray
    q: np.ndarray
    mode: np.ndarray
    offset: np.ndarray


def records_for(path,teachers):
    metadata=json.loads(path.read_text(encoding="utf-8-sig"))
    screenshot=path.with_name("screenshot.png")
    key=sha256((str(path)+digest(path)+digest(screenshot)).encode()).hexdigest()
    cache=CACHE/(key+'.npz')
    if cache.exists():
        with np.load(cache) as data:
            return Record(*(data[k] for k in Record.__annotations__))
    sample,_=read_sample(screenshot,metadata)
    boxes,gray=propose(sample.image,True)
    features=feature_matrix(sample.image,gray,boxes)
    rich,prior=context_inputs(sample.image,boxes,features,gray,teachers)
    count=len(boxes)
    if len(sample.boxes) and count:
        overlaps=np.stack([iou(b,boxes) for b in sample.boxes])
        best=sample.boxes[overlaps.argmax(0)]
        quality=overlaps.max(0)
        mode=best[:,4].astype(int)+1
        scale=(boxes[:,2:4]-boxes[:,:2])[:,[0,1,0,1]]
        offset=((best[:,:4]-boxes[:,:4])/scale).clip(-.35,.35)
    else:
        quality=np.zeros(count,np.float32)
        mode=np.ones(count,dtype=int)
        offset=np.zeros((count,4),np.float32)
    record=Record(boxes,rich,prior,quality.astype(np.float32),mode,offset.astype(np.float32))
    np.savez(cache,**record.__dict__)
    return record


def prepare_metrics(path):
    meta=json.loads(path.read_text(encoding='utf-8-sig'))
    sample,mapping=read_sample(path.with_name('screenshot.png'),meta)
    scale,_,_,w,h=mapping
    size=np.clip(h*(960/w)/540,.77,1.28)*w/960*scale
    foot=max(1,round(14*size)),max(1,round(21*size))
    return Prepared(sample,None,None,None,long_text_ledges(sample.image),mapping,landings(sample.boxes,*foot),foot)


def selection_groups():
    rng=np.random.default_rng(SEED+5)
    return dict(detail=paths(Path('corpus/detail-v1/validation')),
                public=paths(Path('corpus/public-web/validation')),
                apps=paths(Path('corpus/vision-holdout/validation')),
                browser=subset(Path('corpus/browser-v1/validation'),6,rng),
                synthetic=subset(Path('corpus/robust-synthetic/validation'),12,rng))


def training_groups(probe):
    rng=np.random.default_rng(SEED)
    novel=subset(Path('corpus/robust-synthetic/train'),140,rng)
    if not probe and len(novel)<140:
        raise RuntimeError("Wait for 140 representative new training images before the release fit")
    return dict(real=paths(Path("corpus/detail-v1/train"))+paths(Path("corpus/public-web/train"))+
                     paths(Path("corpus/vision-train/train")),
                replay=subset(Path("corpus/v3/train"),78,rng)+subset(Path("corpus/browser-v1/train"),32,rng),
                new=novel)


def metadata_summary(groups):
    return {k:dict(screens=len(paths_),labels=sum(len(json.loads(p.read_text(encoding='utf-8-sig'))['labels'])
                                                   for p in paths_),files=[str(p) for p in paths_])
            for k,paths_ in groups.items()}


def annotated_texture_ids(paths_,records):
    # Patches are negative evidence for proposals wholly inside the textured region.
    # Positive labels always take precedence when a texture lies on a true control.
    hits = []
    for path,record in zip(paths_,records):
        meta=json.loads(path.read_text(encoding='utf-8-sig'))
        patches=meta.get('hard_negative_patches',[])
        mask=np.zeros(len(record.boxes),dtype=bool)
        if patches:
            w,h=meta['width'],meta['height']
            ratio=min(960/w,540/h)
            dx=(960-max(1,round(w*ratio)))//2
            dy=(540-max(1,round(h*ratio)))//2
            x,y,xx,yy=record.boxes[:,:4].T
            for region in patches:
                left,top,right,bottom=[region[k]*ratio+d for k,d in zip(
                    ('x1','y1','x2','y2'),(dx,dy,dx,dy))]
                mask|=(x>=left-1)&(y>=top-1)&(xx<=right+1)&(yy<=bottom+1)
        hits.append(mask)
    return np.concatenate(hits) if hits else np.empty(0,dtype=bool)


def make_tensors(groups,records,device,scaler=None):
    ordered=[r for photos in records.values() for r in photos]
    rich=np.concatenate([r.rich for r in ordered])
    prior=np.concatenate([r.prior for r in ordered])
    quality=np.concatenate([r.q for r in ordered])
    mode=np.concatenate([r.mode for r in ordered])
    offset=np.concatenate([r.offset for r in ordered])
    # Equalize scene domains during normalization to avoid frequent synthetic UI rows dominating.
    item_groups=np.repeat(np.arange(len(ordered)),[len(r.boxes) for r in ordered])
    rng=np.random.default_rng(SEED)
    norm_ids=np.concatenate([rng.choice(np.flatnonzero(item_groups==i),min(512,len(r.boxes)),replace=False)
                             for i,r in enumerate(ordered) if len(r.boxes)])
    mean=rich[norm_ids].mean(0)
    std=rich[norm_ids].std(0).clip(.002)
    if scaler is not None:
        mean,std = scaler
    # Normalize with float32 to match CPU deployment.
    xt=torch.from_numpy(((rich-mean)/std).clip(-7,7)).to(device)
    pt=torch.from_numpy(prior).to(device)
    q=torch.from_numpy(quality).to(device)
    mt=torch.from_numpy(mode).to(device)
    ot=torch.from_numpy(offset).to(device)
    pools={}
    start=0
    for name,rr in records.items():
        n=sum(len(r.boxes) for r in rr)
        ids=np.arange(start,start+n); start+=n
        good=ids[quality[ids]>=.50]
        reject=ids[quality[ids]<.35]
        hard=reject[np.exp(prior[reject,0])<.70]
        near=ids[(quality[ids]>=.35)&(quality[ids]<.50)]
        explicit=ids[annotated_texture_ids(groups[name],rr)]
        explicit=explicit[quality[explicit]<.35]
        if len(good):
            pools[name]=(good,reject,hard if len(hard) else reject,near if len(near) else reject,explicit)
    return mean,std,xt,pt,q,mt,ot,pools


def draw_batch(pools,rng,real_fraction):
    portions=dict(real=real_fraction,new=(1-real_fraction)*.52,replay=(1-real_fraction)*.48)
    renorm=sum(portions[name] for name in pools)
    chunks=[]
    for name,(good,neg,hard,near,explicit) in pools.items():
        n=1024*portions[name]/renorm
        for pool,frac in ((good,.34),(neg,.29),(hard,.23),(near,.07),(explicit if len(explicit) else neg,.07)):
            chunks.append(rng.choice(pool,round(n*frac)))
    return np.concatenate(chunks)


def validation_metrics(metrics,ranked,threshold):
    # Balanced across distinct source families. Scores reward precision without permitting
    # the degenerate all-background solution. F0.7 weights precision above recall.
    result={}; objective=0; mass=0
    for group,preps in metrics.items():
        if not preps:continue
        values=score_at_threshold(preps,ranked[group],threshold)
        p,r=values['p50'],values['r50']
        f07=1.49*p*r/max(1e-8,.49*p+r)
        lp,lr=values['ledge_p'],values['ledge_r']
        lf08=1.64*lp*lr/max(1e-8,.64*lp+lr)
        quality=.45*f07+.45*lf08+.10*values['small_recall']
        weight=GROUP_WEIGHTS[group]
        objective+=weight*quality;mass+=weight
        result[group]={k:values[k] for k in ('p50','r50','f1','ledge_p','ledge_r','ledge_f1','small_recall')}
    return objective/max(1e-8,mass),result


def head_outputs(head,means,stds,all_entries,device):
    scores={}
    head.eval()
    with torch.inference_mode():
        for group,entries in all_entries.items():
            slots=[]
            for r in entries:
                if not len(r.boxes):
                    slots.append((np.empty((0,3),np.float32),np.empty((0,4),np.float32)));continue
                x=torch.from_numpy(((r.rich-means)/stds).clip(-7,7)).to(device)
                prior=torch.from_numpy(r.prior).to(device)
                logits,offset=head(x,prior)
                slots.append((logits.cpu().numpy(),offset.cpu().numpy()))
            scores[group]=slots
    return scores


def ranked_context(entries,outputs,mix,correction):
    answer={}
    for group,records in entries.items():
        per_scene=[]
        for r,(logits,offset) in zip(records,outputs[group]):
            fused=mix*logits+(1-mix)*r.prior
            probabilities=np.exp(fused-fused.max(1,keepdims=True)) if len(fused) else np.empty((0,3),np.float32)
            probabilities/=np.maximum(.00001,probabilities.sum(1,keepdims=True))
            boxes=refine_boxes(r.boxes,correction*offset,(540,960))
            per_scene.append(suppress(boxes,probabilities))
        answer[group]=per_scene
    return answer


def fit(args):
    torch.set_num_threads(2)
    torch.manual_seed(SEED)
    torch.backends.cudnn.benchmark=False
    torch.use_deterministic_algorithms(True)
    device=torch.device(args.device)
    target=args.output; target.mkdir(parents=True,exist_ok=True);CACHE.mkdir(parents=True,exist_ok=True)
    source_files=training_groups(args.probe)
    validation_files=selection_groups()
    if not args.probe and len(validation_files['synthetic'])<6:
        raise RuntimeError('New synthetic validation was not generated yet.')
    teacher_data=[torch.load(BASE[k],weights_only=True,map_location='cpu') for k in ('desktop','web')]
    teachers=[unpack(p) for p in teacher_data]
    print("Training",[(g,len(v)) for g,v in source_files.items()],"validation",[(g,len(v)) for g,v in validation_files.items()],flush=True)
    records={g:[records_for(path,teachers) for path in group] for g,group in source_files.items()}
    reserve={g:[records_for(path,teachers) for path in group] for g,group in validation_files.items()}
    metric_reserve={g:[prepare_metrics(path) for path in group] for g,group in validation_files.items()}
    mean,std,xt,prior,q,mode,offset,pools=make_tensors(source_files,records,device)
    best=-1;selection=[]; winner=None
    # Compare hard-negative-heavy training against softer old-score preservation.
    for real_fraction,conserve in ((.56,.18),(.70,.06)):
        rng=np.random.default_rng(SEED+2);torch.manual_seed(SEED+2)
        head=ContextHead(len(mean)).to(device)
        optimizer=torch.optim.AdamW(head.parameters(),lr=.0007,weight_decay=.015)
        for step in range(1,max(STEPS)+1):
            head.train()
            idx=torch.as_tensor(draw_batch(pools,rng,real_fraction),device=device)
            logits,shift=head(xt[idx],prior[idx])
            quality=q[idx];types=mode[idx]
            positive=quality>=.5
            strength=((quality-.32)/.68).clamp(0,1).sqrt()
            target_soft=torch.zeros_like(logits)
            target_soft[:,0]=1-strength
            target_soft.scatter_(1,types[:,None],strength[:,None])
            nll=-(target_soft*logits.log_softmax(1)).sum(1).mean()
            distill=-(prior[idx].softmax(1)*logits.log_softmax(1)).sum(1).mean()
            reg=F.smooth_l1_loss(shift[positive],offset[idx][positive],beta=.06) if positive.any() else 0
            loss=(1-conserve)*nll+conserve*distill+.7*reg
            optimizer.zero_grad(set_to_none=True);loss.backward();optimizer.step()
            if step not in STEPS:continue
            outputs=head_outputs(head,mean,std,reserve,device)
            for mix,correction in ((1.,1.),(.60,1.),(.60,0.)):
                rankings=ranked_context(reserve,outputs,mix,correction)
                # Scoring the full validation set at several operating points includes
                # the same high-confidence text rescue and pixel clipping as deployment.
                for gate in GATES:
                    score,detail=validation_metrics(metric_reserve,rankings,gate)
                    row=dict(step=step,mix=mix,refinement=correction,threshold=gate,
                             fraction_real=real_fraction,preserve_prior=conserve,objective=score,groups=detail)
                    selection.append(row)
                    if score>best:
                        best=score;winner=row
                        torch.save(dict(context_version=1,teachers=teacher_data,head={k:v.detach().cpu() for k,v in head.state_dict().items()},
                                        mean=torch.from_numpy(mean),std=torch.from_numpy(std),mix=mix,
                                        refinement=correction,threshold=gate),target/'selector.pt')
            print("trial",real_fraction,step,"best",round(best,4),flush=True)
    selection_info=dict(training=metadata_summary(source_files),validation=metadata_summary(validation_files),
                        winner=winner,trial_history=selection,checkpoint_sha256=digest(target/'selector.pt'),
                        seed=SEED,device=args.device,probe=args.probe)
    write_json(target/'selection.json',selection_info)
    print("Frozen",winner['step'],winner['threshold'],winner['mix'],winner['refinement'],flush=True)


def model_suite(root):
    ck=root/'selector.pt'
    candidate=ContextEngine(ck)
    return {'desktop_v6':(Engine(BASE['desktop']),.86),'web_v7':(Engine(BASE['web']),.65),
            'detail':(Engine(DETAIL_MODEL),.56),'context':(candidate,candidate.threshold)}


def baseline_thresholds(models):
    """Control for apparent improvements available just by moving an existing confidence gate."""
    validation=selection_groups()
    targets={g:[prepare_metrics(p) for p in group] for g,group in validation.items()}
    calibrated={}
    for name,(engine,_) in models.items():
        if name=='context':continue
        ranked={g:[engine.process(prep.sample)[1] for prep in entries] for g,entries in targets.items()}
        results=[]
        for threshold in GATES:
            score,groups=validation_metrics(targets,ranked,threshold)
            results.append((score,threshold,groups))
        score,threshold,groups=max(results,key=lambda row:row[0])
        calibrated[name]=dict(objective=score,threshold=threshold,groups=groups)
    return calibrated


def evaluate(args):
    root=args.output;meta=json.loads((root/'selection.json').read_text())
    if meta['probe'] or meta['checkpoint_sha256']!=digest(root/'selector.pt'): raise ValueError("Final checkpoint is not frozen.")
    models=model_suite(root)
    calibrated=baseline_thresholds(models)
    # Do not consult the final split at all until selection and threshold calibration finish.
    write_json(root/'baseline-calibration.json',calibrated)
    if (root/'evaluation.json').exists() and not args.repeat:raise FileExistsError('Evaluation already exists')
    groups=evaluation_sets()
    held=paths(FINAL)
    if len(held)<8:raise RuntimeError('Final eight-source visual annotation set is incomplete.')
    groups={'robust_final':held,**{k:groups[k] for k in ('detail_final','public_final','user_real','user_synthetic','vision_apps','detail_validation','public_validation')}}
    result={}
    for group,files in groups.items():
        metrics=[prepare_metrics(p) for p in files]
        scores={}
        for name,(engine,threshold) in models.items():
            durations=[];ranked=[]
            for prep in metrics:
                start=perf_counter();_,ranking=engine.process(prep.sample)
                durations.append((perf_counter()-start)*1000);ranked.append(ranking)
            summary=score_at_threshold(metrics,ranked,threshold)
            summary.update(ap50=average_precision([p.sample for p in metrics],ranked),
                           ap75=average_precision([p.sample for p in metrics],ranked,overlap=.75),
                           solid_ap50=average_precision([p.sample for p in metrics],ranked,mode=0),
                           enterable_ap50=average_precision([p.sample for p in metrics],ranked,mode=1),
                           resized_rank_median_ms=float(np.median(durations)),screens=len(files))
            summary['per_screen']={path.parent.name:score_at_threshold([p],[r],threshold)
                                   for path,p,r in zip(files,metrics,ranked)}
            if name in calibrated:
                summary['threshold_only_control']=score_at_threshold(metrics,ranked,calibrated[name]['threshold'])
            scores[name]=summary
            print(group,name, 'AP/P/R/LedgeF1',
                  *(round(float(summary[k]),3) for k in ('ap50','p50','r50','ledge_f1')),flush=True)
        result[group]=scores
    write_json(root/'evaluation.json',dict(checkpoint_sha256=meta['checkpoint_sha256'],sets=result,
        discord=check_discord(args.discord,models),
        note='AP uses ranked raw proposals. Gate metrics include production long-line rescue and native pixel rounding.'))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('operation',choices=['fit','evaluate'])
    p.add_argument('--output',type=Path,default=ROOT)
    p.add_argument('--device',default='cpu')
    p.add_argument('--probe',action='store_true')
    p.add_argument('--repeat',action='store_true')
    p.add_argument('--discord',type=Path)
    args=p.parse_args()
    (fit if args.operation=='fit' else evaluate)(args)
