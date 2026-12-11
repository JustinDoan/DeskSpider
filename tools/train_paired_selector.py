"""Challenge the frozen context selector using paired clean/degraded training screenshots.

Select on original and independently perturbed development samples. The confirmation
set is only opened by the separate evaluate command after the challenger freezes.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image
import torch
from torch.nn import functional as F

from context_selector import ContextEngine, unpack
from train_context_selector import (ROOT, GROUP_WEIGHTS, draw_batch, head_outputs, make_tensors,
                                    metadata_summary, model_suite, prepare_metrics, ranked_context,
                                    records_for, selection_groups, training_groups, validation_metrics)
from train_detail_selector import check_discord, digest, paths, score_at_threshold, write_json
from train_boxes import average_precision, iou


WORK=ROOT/'paired'
SEED=77199


def transform(path, partition, copy):
    identity=f"{path.as_posix()}:{copy}:{SEED}:{digest(path)}"
    seed=int(hashlib.sha256(identity.encode()).hexdigest()[:12],16)
    rng=np.random.default_rng(seed)
    dest=WORK/'views'/partition/f"{path.parent.name}-{seed:012x}"
    target=dest/'labels.json'
    if target.exists(): return target
    dest.mkdir(parents=True,exist_ok=True)
    meta=json.loads(path.read_text(encoding='utf-8-sig'))
    with Image.open(path.with_name("screenshot.png")) as original:
        oldw,oldh=original.size
        ratio=float(rng.choice((.52,.62,.68,.77,.87,1.07,1.19)))
        neww,newh=round(oldw*ratio),round(oldh*ratio)
        image=original.convert('RGB').resize((neww,newh),rng.choice(
            [Image.Resampling.BILINEAR, Image.Resampling.LANCZOS, Image.Resampling.BICUBIC]))
    shade=rng.uniform(.76,1.08)
    tint=rng.uniform(-12,12,size=3)
    lut=np.rint((np.arange(256)[:,None]-127.5)*shade+127.5+tint).clip(0,255).T.astype(np.uint8)
    image=image.point(lut.ravel().tolist())
    quality=int(rng.integers(49,88))
    compressed=io.BytesIO();image.save(compressed,format='JPEG',quality=quality,subsampling=2)
    compressed.seek(0)
    with Image.open(compressed) as src: src.save(dest/'screenshot.png',compress_level=1)
    for kind in ('labels','hard_negative_patches'):
        for b in meta.get(kind,[]):
            for key in ('x1','x2'): b[key]=b[key]*neww/oldw
            for key in ('y1','y2'): b[key]=b[key]*newh/oldh
    meta.update(width=neww,height=newh,filename=dest.name+'.png',source_view=str(path),
                transform=dict(scale=ratio,contrast=shade,tint=tint.tolist(),jpeg=quality,seed=seed))
    write_json(target,meta)
    return target


def sample_paths(group,n,rng):
    return [group[i] for i in sorted(rng.choice(len(group),min(n,len(group)),replace=False))]


def view_groups(clean,partition,numbers):
    rng=np.random.default_rng(SEED)
    result={}
    for group,original in clean.items():
        count=numbers.get(group,len(original))
        selected=sample_paths(original,count,rng)
        result[group]=[transform(p,partition,version) for p in selected
                       for version in (range(2) if group=='real' and partition=='train' else range(1))]
    return result


def paired_soft_targets(records, files, clean_by_path, teacher, device):
    """Distill only identifiable clean proposals; skip uncertain cross-scale assignments."""
    targets=[];mask=[]
    for group,rows in records.items():
        for row,path in zip(rows,files[group]):
            original=Path(json.loads(path.read_text())['source_view'])
            clean=clean_by_path[original]
            if not len(row.boxes):
                continue
            cs=clean.boxes[:,:4]; ds=row.boxes[:,:4]
            truth=np.zeros((len(ds),3),np.float32); truth[:,0]=1
            usable=np.zeros(len(ds),bool)
            if len(cs):
                logits,delta=head_outputs(teacher.head,teacher.mean.numpy(),teacher.std.numpy(),{'s':[clean]},device)['s'][0]
                fused=teacher.mix*logits+(1-teacher.mix)*clean.prior
                probs=np.exp(fused-fused.max(1,keepdims=True));probs/=probs.sum(1,keepdims=True)
                for j in range(0,len(ds),96):
                    query=ds[j:j+96,None,:]
                    shared=np.maximum(0,np.minimum(query[:,:,2:],cs[None,:,2:])-np.maximum(query[:,:,:2],cs[None,:,:2])).prod(2)
                    a=(query[:,:,2:]-query[:,:,:2]).prod(2);b=(cs[:,2:]-cs[:,:2]).prod(1)
                    overlaps=shared/np.maximum(1,a+b-shared)
                    best=overlaps.argmax(1)
                    good=overlaps.max(1)>.55
                    truth[j:j+len(best)]=probs[best]
                    usable[j:j+len(best)]=good
            targets.append(truth);mask.append(usable)
    return torch.from_numpy(np.concatenate(targets)).to(device),torch.from_numpy(np.concatenate(mask)).to(device)


def fit(args):
    torch.manual_seed(SEED);torch.set_num_threads(2)
    device=torch.device('cpu')
    WORK.mkdir(parents=True,exist_ok=True)
    orig=ROOT/'selector.pt';cfg=torch.load(orig,weights_only=True,map_location='cpu')
    teachers=[unpack(s) for s in cfg['teachers']]
    train=training_groups(False);val=selection_groups()
    transformed=view_groups(train,'train',dict(real=42,new=45,replay=25))
    val_changed=view_groups(val,'validation',{})
    def get(groups):
        return {g:[records_for(p,teachers) for p in group] for g,group in groups.items()}
    print("Paired fit sources", {g:len(v) for g,v in transformed.items()},flush=True)
    rc,ra=get(train),get(transformed)
    vc,va=get(val),get(val_changed)
    pc={g:[prepare_metrics(p) for p in paths_] for g,paths_ in val.items()}
    pa={g:[prepare_metrics(p) for p in paths_] for g,paths_ in val_changed.items()}
    anchor=ContextEngine(orig);scaler=anchor.mean.numpy(),anchor.std.numpy()
    _,_,xc,bc,qc,mc,oc,poolc=make_tensors(train,rc,device,scaler)
    _,_,xa,ba,qa,ma,oa,poola=make_tensors(transformed,ra,device,scaler)
    lookup={path:r for group,files in train.items() for path,r in zip(files,rc[group])}
    soft,regmask=paired_soft_targets(ra,transformed,lookup,anchor,device)
    stats=[];best=-1
    # Original operating point is the reference. Only a separate new checkpoint is saved.
    for consistency in (.08,.26):
        torch.manual_seed(SEED);rng=np.random.default_rng(SEED)
        head=ContextEngine(orig).head
        optimizer=torch.optim.AdamW(head.parameters(),lr=.00023,weight_decay=.008)
        for step in range(1,481):
            head.train()
            clean_idx=torch.as_tensor(draw_batch(poolc,rng,.65)[::2])
            aug_idx=torch.as_tensor(draw_batch(poola,rng,.65)[::2])
            x=torch.cat([xc[clean_idx],xa[aug_idx]]);prior=torch.cat([bc[clean_idx],ba[aug_idx]])
            quality=torch.cat([qc[clean_idx],qa[aug_idx]])
            types=torch.cat([mc[clean_idx],ma[aug_idx]]);offset=torch.cat([oc[clean_idx],oa[aug_idx]])
            logits,shift=head(x,prior)
            strength=((quality-.32)/.68).clamp(0,1).sqrt()
            desired=torch.zeros_like(logits);desired[:,0]=1-strength;desired.scatter_(1,types[:,None],strength[:,None])
            hardloss=-(desired*logits.log_softmax(1)).sum(1).mean()
            with torch.no_grad():
                old_logits,_=anchor.head(x[:len(clean_idx)],prior[:len(clean_idx)])
                old=old_logits.softmax(1)
            cleanloss=-(old*logits[:len(clean_idx)].log_softmax(1)).sum(1).mean()
            ok=regmask[aug_idx]
            kl=-(soft[aug_idx][ok]*logits[len(clean_idx):][ok].log_softmax(1)).sum(1).mean()
            positive=quality>=.5
            bbox=F.smooth_l1_loss(shift[positive],offset[positive],beta=.06)
            loss=(.82-consistency)*hardloss+.18*cleanloss+consistency*kl+.70*bbox
            optimizer.zero_grad(set_to_none=True);loss.backward();optimizer.step()
            if step not in (80,220,480):continue
            outc=head_outputs(head,*scaler,vc,device);outa=head_outputs(head,*scaler,va,device)
            for mix in (.6,.80):
                ranks_c=ranked_context(vc,outc,mix,1.);ranks_a=ranked_context(va,outa,mix,1.)
                for threshold in (.48,.53,.60,.67):
                    clean_score,clean_metrics=validation_metrics(pc,ranks_c,threshold)
                    aug_score,aug_metrics=validation_metrics(pa,ranks_a,threshold)
                    objective=.5*clean_score+.5*aug_score
                    trial=dict(consistency=consistency,step=step,mix=mix,threshold=threshold,
                               objective=objective,clean=clean_score,aug=aug_score,clean_groups=clean_metrics,aug_groups=aug_metrics)
                    stats.append(trial)
                    if objective>best:
                        best=objective;winner=trial
                        new=dict(cfg,head={k:v.detach().cpu() for k,v in head.state_dict().items()},
                                 threshold=threshold,mix=mix)
                        torch.save(new, WORK/'selector.pt')
            print('paired',consistency,step,round(best,4),flush=True)
    write_json(WORK/'selection.json',dict(champion=digest(orig),checkpoint_sha256=digest(WORK/'selector.pt'),
        augmentation_seed=SEED,train_clean=metadata_summary(train),train_paired=metadata_summary(transformed),
        clean_validation=metadata_summary(val),augmented_validation=metadata_summary(val_changed),
        winner=winner,trials=stats))
    print("Frozen",winner['threshold'],winner['step'],winner['mix'],flush=True)


def duel(args):
    record=json.loads((WORK/'selection.json').read_text())
    if digest(WORK/'selector.pt')!=record['checkpoint_sha256']: raise RuntimeError("Challenger changed after freeze")
    clean=paths(Path('corpus/robust-v1/confirmation'))
    if not args.confirm_count or len(clean)!=args.confirm_count:
        raise RuntimeError("Confirmation needs exactly the independently locked source count.")
    if (WORK/'evaluation.json').exists() and not args.repeat: raise FileExistsError("Confirmation already evaluated")
    base=model_suite(ROOT)
    engine=ContextEngine(WORK/'selector.pt');base['paired']=(engine,engine.threshold)
    val=selection_groups()
    groups={'confirmation':clean,'confirmation_degraded':[transform(p,'confirmation',0) for p in clean],
            'first_lock':paths(Path('corpus/robust-v1/test')),
            'detail_validation':val['detail'],'public_validation':val['public'],
            'apps_validation':val['apps']}
    results={}
    for group,files in groups.items():
        data=[prepare_metrics(p) for p in files]
        rows={}
        for name,(e,gate) in base.items():
            ranked=[e.process(p.sample)[1] for p in data]
            scores=score_at_threshold(data,ranked,gate)
            scores.update(screens=len(data),ap50=average_precision([p.sample for p in data],ranked),
                          ap75=average_precision([p.sample for p in data],ranked,overlap=.75))
            scores['per_screen']={f.parent.name:score_at_threshold([p],[b],gate) for f,p,b in zip(files,data,ranked)}
            rows[name]=scores
            print(group,name,*(round(float(scores[k]),3) for k in ('ap50','p50','r50','ledge_f1')),flush=True)
        results[group]=rows
    write_json(WORK/'evaluation.json',dict(champion=record['champion'],challenger=record['checkpoint_sha256'],
              confirmation_files=[str(p) for p in clean],sets=results,discord=check_discord(args.discord,base)))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation',choices=('fit','evaluate'))
    parser.add_argument('--confirm-count',type=int)
    parser.add_argument('--discord',type=Path)
    parser.add_argument('--repeat',action='store_true')
    args=parser.parse_args()
    (fit if args.operation=='fit' else duel)(args)
