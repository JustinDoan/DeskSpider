"""An optional high-resolution scan that supplements a full desktop map with small solid controls."""
from pathlib import Path
from time import perf_counter
from uuid import uuid4

import cv2
import numpy as np
from PIL import Image

from shape_refinement import refine_shapes
from geometry_core import Sample, iou, MODES, SIZE, long_text_ledges, text_contrast


def fitted(image):
    w,h=image.size
    scale=min(SIZE[0]/w,SIZE[1]/h)
    sw,sh=max(1,round(w*scale)),max(1,round(h*scale))
    dx,dy=(SIZE[0]-sw)//2,(SIZE[1]-sh)//2
    rgb=np.asarray(image.resize((sw,sh),Image.Resampling.BILINEAR))
    if (sw,sh)!=SIZE:
        rgb=cv2.copyMakeBorder(rgb,dy,SIZE[1]-sh-dy,dx,SIZE[0]-sw-dx,cv2.BORDER_REPLICATE)
    return Sample('crop',rgb,np.empty((0,5),np.float32)),(scale,dx,dy,w,h)


def native(boxes,mapping):
    scale,dx,dy,w,h=mapping
    result=boxes.copy()
    coords=np.rint((result[:,:4]-[dx,dy,dx,dy])/scale).clip(0,[w,h,w,h])
    result[:,:4]=coords
    return result[(coords[:,2]-coords[:,0]>=3)&(coords[:,3]-coords[:,1]>=3)]


def region_candidates(image,engine,spec,full_map,cache=None):
    full_scale,dx,dy,w,h=full_map
    # Five percent overlap on each side plus the excess tile area gives redundant
    # interior observations while keeping the four tiles materially above full resolution.
    tw,th=round(w*spec),round(h*spec)
    parts=[]
    for x,y in ((0,0),(w-tw,0),(0,h-th),(w-tw,h-th)):
        sample,mapping=fitted(image.crop((x,y,x+tw,y+th)))
        # Cache only the last normalized crop at this corner. Exact pixel
        # equality permits reuse even when the full desktop map changed.
        corner=(x==0,y==0)
        previous=cache.get(corner) if cache is not None else None
        if previous is not None and np.array_equal(sample.image,previous[0]):
            rank=previous[1]
        else:
            _,rank=getattr(engine,"process_crop",engine.process)(sample)
            if cache is not None:
                cache[corner]=(sample.image,rank)
        boxes=native(rank,mapping)
        if not len(boxes):continue
        a,b,c,d=boxes[:,:4].T
        border=5/mapping[0]
        # Reject any crop-truncated rectangle on an internal seam. True screen edges survive.
        keep=((x==0)|(a>border))&((y==0)|(b>border))&((x+tw==w)|(c<tw-border))&((y+th==h)|(d<th-border))
        boxes=boxes[keep&(boxes[:,4]==0)].copy()
        boxes[:,:4]=(boxes[:,:4]+[x,y,x,y])*full_scale+[dx,dy,dx,dy]
        bw,bh=(boxes[:,2:4]-boxes[:,:2]).T
        # The full-frame model retains ownership of panes, artwork, and large media.
        small=(bw*bh<2300)&(bh<43)&(bw<180)&(bh>2.5)&(bw>4)
        parts.append(boxes[small])
    return np.vstack(parts) if parts else np.empty((0,6),np.float32)


def fuse(base,detail,gate,crop_gate,prior_weight):
    if not len(detail):return base[base[:,5]>=gate]
    survivors=base[base[:,5]>=gate]
    solid=base[base[:,4]==0]
    accepted=[]
    # Agreement with a weaker full-frame detection boosts calibration of the crop.
    # Duplicates against the ordinary map never displace an accepted full-frame box.
    for det in detail:
        affinity=iou(det,solid) if len(solid) else np.empty(0)
        nearby=affinity>=.42
        support=solid[nearby,5].max() if np.any(nearby) else 0.
        score=(1-prior_weight)*det[5]+prior_weight*support
        if score>=crop_gate:
            scored=det.copy();scored[5]=score;accepted.append(scored)
    accepted.sort(key=lambda b:-b[5])
    held=survivors.copy()
    for b in accepted:
        if len(held):
            overlap=iou(b,held)
            if np.any(overlap>=.45):continue
            w,h=b[2:4]-b[:2]
            # An already selected solid covering most of this short text fragment
            # on the same baseline is a better platform than both nested fragments.
            horizontal=np.maximum(0,np.minimum(b[2],held[:,2])-np.maximum(b[0],held[:,0]))
            same_row=(np.abs(b[1]-held[:,1])<=2.8)&(np.abs(b[3]-held[:,3])<=3.2)
            if np.any(same_row&(held[:,4]==0)&(horizontal>.82*w)):continue
        held=np.vstack([held,b])
    return held


class TiledEngine:
    def __init__(self,checkpoint,configuration,model=None):
        if model is None:
            from context_selector import ContextEngine
            model=ContextEngine(checkpoint)
        self.model=model
        self.config=configuration
        self.threshold=configuration['full_gate']
        self.tile_cache={}

    def raw(self,path):
        with Image.open(path) as src:image=src.convert('RGB')
        sample,mapping=fitted(image)
        return sample,mapping,*self.ranks(image,sample,mapping)

    def ranks(self,image,sample,mapping):
        _,full=self.model.process(sample)
        tiles=region_candidates(image,self.model,self.config['fraction'],mapping,self.tile_cache)
        return full,tiles

    def geometry(self,path,threshold=None,appearance=False):
        start=perf_counter()
        with Image.open(path) as src:image=src.convert('RGB')
        sample,mapping=fitted(image)
        future=self.model.start_text(sample.image,True) if hasattr(self.model,"start_text") else None
        base,tiles=self.ranks(image,sample,mapping)
        gate=self.threshold if threshold is None else threshold
        # Move the crop gate by the same number of probability points when a caller
        # explicitly changes sensitivity, while preserving the validated operating point.
        crop_gate=np.clip(self.config['crop_gate']+gate-self.threshold,0,1)
        accepted=list(fuse(base,tiles,gate,crop_gate,self.config['prior_weight']))
        if future is None:
            contrast=text_contrast(sample.image)
            ledges=long_text_ledges(sample.image,contrast)
            rows=None
        else:
            contrast,ledges,rows=future.result()
        for line in ledges:
            if line[5]<gate:continue
            if not any(b[4]==0 and abs(b[1]-line[1])<5 and b[0]<=line[0]+9 and b[2]>=line[2]-9 for b in accepted):
                accepted.append(line)
        boxes=np.asarray(accepted,np.float32).reshape(-1,6)
        output=[]
        ratio,dx,dy,w,h=mapping
        for box in boxes:
            coordinates=native(box[None,:],mapping)
            if not len(coordinates):continue
            points=coordinates[0,:4].astype(int)
            shape=dict(zip(('x1','y1','x2','y2'),map(int,points)),id=str(uuid4()),type="box",
                       mode=MODES[int(box[4])],sides=[],confidence=float(box[5]))
            if appearance:
                l,t,r,b=np.rint(box[:4]).astype(int)
                patch=sample.image[t:b,l:r]
                shape['appearance']=cv2.resize(patch,(12,4),interpolation=cv2.INTER_AREA).tobytes().hex()
            output.append(shape)
        output=refine_shapes(sample.image,mapping,output,*contrast,rows=rows,cache=getattr(self.model,"surface_cache",None))
        return dict(width=w,height=h,labels=output,threshold=float(gate),ms=round((perf_counter()-start)*1000,1))
