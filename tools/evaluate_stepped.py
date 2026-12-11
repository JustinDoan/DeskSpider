"""Train the small context veto and evaluate the shipped detector on held-out paired screenshots."""
import argparse
import json
from pathlib import Path
import tempfile

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
MODEL=ROOT/'tools/surface_context_weights.json'

def render(seed,media):
    rng=np.random.default_rng(seed)
    bg=int(rng.integers(22,78)) if seed%2 else int(rng.integers(178,234))
    fg=255-bg
    def tint(n):return tuple(np.clip(np.array([n+4,n,n+8]),0,255).tolist())
    im=Image.new('RGB',(960,540),tint(bg))
    d=ImageDraw.Draw(im)
    xy=(int(rng.integers(85,130)),int(rng.integers(150,210)))
    x,y=xy;w=int(rng.integers(170,330));h=int(rng.integers(80,160))
    cut_x=int(rng.integers(w//3,2*w//3));cut_y=int(rng.integers(h//3,2*h//3))
    tx,ty=int(rng.integers(76,108)),int(rng.integers(50,72))
    font=ImageFont.truetype(str(Path('C:/Windows/Fonts')/['segoeui.ttf','arial.ttf','tahoma.ttf'][seed%3]),int(rng.integers(14,19)))
    words=['These elements are visible along the upper edge of this window.',
           'Mica follows the longer sentence across the desktop.',
           'The document continues on a second and shorter line.']
    lines=[words[seed%3],'A shorter second line.']
    text=[]
    for i,line in enumerate(lines):
        l,t,r,b=d.textbbox((tx,ty+22*i),line,font=font)
        text.append([l,t,r,b])
    group=(tx,text[0][1],text[0][2],text[-1][3])
    if media:
        # The central artwork is pixel-identical. Only its surrounding card changes.
        coarse=rng.integers(0,256,(60,90,3),dtype=np.uint8)
        fine=rng.integers(0,256,(130,180,3),dtype=np.uint8)
        texture=cv2.addWeighted(cv2.resize(coarse,(650,390),interpolation=cv2.INTER_CUBIC),.7,
                                cv2.resize(fine,(650,390),interpolation=cv2.INTER_LINEAR),.3,0)
        im.paste(Image.fromarray(texture),(35,24))
        for l,t,r,b in [group,(x,y,x+w,y+h)]:
            pad=int(rng.integers(2,9));d.rectangle((l-pad,t-pad,r+pad,b+pad),fill=tint(bg))
    else:
        d.rounded_rectangle((25,20,665,402),radius=8,outline=tint(bg+12 if bg<100 else bg-12))
        d.rectangle((680,32,917,460),outline=tint(fg),width=2)
    d.rectangle((x,y,x+w-1,y+h-1),fill=tint(fg))
    right=bool(seed&1);bottom=bool(seed&2)
    notch=(x+cut_x if right else x,y+cut_y if bottom else y,x+w-1 if right else x+cut_x-1,y+h-1 if bottom else y+cut_y-1)
    d.rectangle(notch,fill=tint(bg))
    for i,line in enumerate(lines):d.text((tx,ty+22*i),line,font=font,fill=tint(fg))
    return im,{'panel':(x,y,x+w,y+h),'notch':notch,'text':text,'paragraph':group}

def train():
    from surface_context import context_features
    features=[];targets=[]
    for seed in range(96):
        for media in (False,True):
            image,ref=render(seed,media)
            gray=cv2.cvtColor(np.asarray(image),cv2.COLOR_RGB2GRAY)
            for box in [ref['panel'],ref['paragraph']]:
                features.append(context_features(gray,box));targets.append(int(media))
    x=np.array(features);y=np.array(targets)
    w=np.zeros(x.shape[1]);bias=0.
    for _ in range(3500):
        diff=1/(1+np.exp(-np.clip(x@w+bias,-30,30)))-y
        w-=.25*(x.T@diff/len(y)+.001*w);bias-=.25*diff.mean()
    MODEL.write_text(json.dumps({'weights':w.tolist(),'bias':float(bias),'threshold':2.5},indent=2)+'\n')

def evaluate(out):
    from visual_model import Engine
    engine=Engine(ROOT/'runs/geometry-v6/selector.pt')
    stats=dict(scenes=0,panels=0,rows=0,decorative_panels=0,decorative_rows=0,decorative_box_hits=0)
    fidelity=[];boxed=[];legacy_false=0
    for seed in range(192,216):
        for media in (False,True):
            im,ref=render(seed,media)
            with tempfile.TemporaryDirectory() as folder:
                p=Path(folder)/'frame.png';im.save(p)
                labels=engine.geometry(p,.86)['labels']
                if media:
                    legacy=engine.geometry(p,.86,refine=False)['labels']
                    legacy_false+=sum(s.get('mode')=='solid' and any(max(abs(s[k]-v) for k,v in zip(('x1','y1','x2','y2'),box))<=5
                        for box in [ref['panel'],ref['paragraph'],*ref['text']]) for s in legacy)
            panel=[s for s in labels if s.get('outline') and max(abs(s[k]-v) for k,v in zip(('x1','y1','x2','y2'),ref['panel']))<=5]
            rows=sum(any(s['type']=='floor' and abs(s['y1']-t)<=4 and abs(s['x1']-l)<=5 and abs(s['x2']-r)<=6 for s in labels)
                     for l,t,r,b in ref['text'])
            if media:
                stats['decorative_panels']+=len(panel);stats['decorative_rows']+=rows
                stats['decorative_box_hits']+=sum(s['type']=='box' and s.get('mode')=='solid' and
                    any(max(abs(s[k]-v) for k,v in zip(('x1','y1','x2','y2'),box))<=5 for box in [ref['panel'],ref['paragraph'],*ref['text']]) for s in labels)
            else:
                stats['scenes']+=1;stats['panels']+=len(panel);stats['rows']+=rows
                l,t,r,b=ref['panel'];nx,ny,ex,ey=ref['notch']
                target=np.zeros((540,960),np.uint8);target[t:b,l:r]=1;target[ny:ey+1,nx:ex+1]=0
                prediction=np.zeros_like(target)
                if panel:
                    s=panel[0]
                    points=np.int32([[round(s['x1']+x*(s['x2']-s['x1'])/1000),round(s['y1']+y*(s['y2']-s['y1'])/1000)] for x,y in s['outline']])
                    cv2.fillPoly(prediction,[points],1)
                fidelity.append(float((target & prediction).sum()/max(1,(target | prediction).sum())))
                boxed.append(float(target.sum()/((r-l)*(b-t))))
            if seed==193 and not media:
                out.mkdir(parents=True,exist_ok=True);im.save(out/'screenshot.png')
                (out/'replay.json').write_text(json.dumps({'labels':labels,'reference':ref},indent=2)+'\n')
    stats['mean_panel_mask_iou']=round(float(np.mean(fidelity)),3)
    stats['mean_exact_box_mask_iou']=round(float(np.mean(boxed)),3)
    stats['legacy_decorative_box_hits']=legacy_false
    overlap_hits=0
    for seed in range(220,232):
        im,ref=render(seed,False)
        l,t,r,b=ref['notch'];panel=ref['panel']
        front=(l-22 if l==panel[0] else l,t-17 if t==panel[1] else t,
               r+22 if r==panel[2]-1 else r,b+17 if b==panel[3]-1 else b)
        ImageDraw.Draw(im).rectangle(front,fill=(86,139,173))
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder)/'overlap.png';im.save(p);labels=engine.geometry(p,.86)['labels']
        overlap_hits+=int(any(s.get('outline') and max(abs(s[k]-v) for k,v in zip(('x1','y1','x2','y2'),panel))<=5 for s in labels))
    stats['overlapping_panel_hits']=overlap_hits
    stats['overlapping_panel_cases']=12
    stats['real_pages']={}
    for p in sorted((ROOT/'corpus/public-final/validation').glob('*/screenshot.png')):
        result=engine.geometry(p,.86)
        stats['real_pages'][p.parent.name]=dict(ledges=sum(s['type']=='floor' for s in result['labels']),
                                                polygons=sum('outline' in s for s in result['labels']))
    print(json.dumps(stats));(out/'evaluation.json').write_text(json.dumps(stats,indent=2)+'\n')

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--train',action='store_true')
    parser.add_argument('--out',type=Path,default=ROOT/'runs/stepped-geometry')
    args=parser.parse_args()
    if args.train:train()
    evaluate(args.out)
