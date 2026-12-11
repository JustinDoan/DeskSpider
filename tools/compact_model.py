"""CPU screenshot inference using frozen weights exported by export_selector.py."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import os
import json
from pathlib import Path
import sys

import numpy as np

from context_geometry import contextualize, refine_boxes
from geometry_core import GeometryEngine, PixelFeatureCache, ProposalCache, feature_matrix, propose, suppress
from tiled_selector import TiledEngine
from shape_refinement import SurfaceCache

# Screen-wide glyph extraction is independent of proposal scoring. One extra
# worker overlaps the OpenCV calls without creating a pool per profile or frame.
_text_pool=ThreadPoolExecutor(max_workers=1) if (os.cpu_count() or 1)>2 else None

def linear(x,w,b):
    return (x @ w.T)+b

def norm(x,w,b):
    delta=x-x.mean(axis=1,keepdims=True)
    return delta / np.sqrt((delta*delta).mean(axis=1,keepdims=True)+1e-5)*w+b

def silu(x):
    return x/(1+np.exp(-np.clip(x,-80,80)))

def softmax(x):
    p=np.exp(x-x.max(axis=1,keepdims=True))
    return p/p.sum(axis=1,keepdims=True)

class CompactEngine(GeometryEngine):
    def __init__(self,path):
        with np.load(path,allow_pickle=False) as data:
            self.arrays={k:data[k] for k in data.files}
        a=self.arrays
        self.context='classify.weight' in a
        self.paragraphs=self.context or bool(a['paragraphs'])
        self.threshold=float(a['threshold'])
        self.members=int(a['members'])
        self.surface_cache=SurfaceCache()
        self.contrast_cache={}
        self.proposals=ProposalCache()
        self.pixels=PixelFeatureCache()

    def layer(self,op,x,key):
        return op(x,self.arrays[key+'.weight'],self.arrays[key+'.bias'])

    def scores(self,features):
        if not len(features):
            return [np.empty((0,3),np.float32) for _ in range(self.members)]
        scores=[]
        for i in range(self.members):
            prefix=f'm{i}.'
            x=np.clip((features-self.arrays[prefix+'mean'])/self.arrays[prefix+'std'],-8,8)
            n=prefix+'network.'
            x=self.layer(linear,x,n+'0')
            x=silu(self.layer(norm,x,n+'1'))
            x=silu(self.layer(linear,x,n+'4'))
            scores.append(softmax(self.layer(linear,x,n+'6')))
        return scores

    def start_text(self,image,refine):
        return _text_pool.submit(self.text_evidence,image,refine) if _text_pool is not None else None

    def scan(self,sample,refine):
        future=self.start_text(sample.image,refine)
        if future is None:
            return super().scan(sample,refine)
        return self.process(sample)[1],future.result()

    def process_crop(self,sample):
        return self.process(sample,cache=False)

    def process(self,sample,cache=True):
        boxes,gray=propose(sample.image,self.paragraphs,self.proposals if cache else None)
        if not len(boxes):
            return boxes,np.empty((0,6),np.float32)
        features=feature_matrix(sample.image,gray,boxes,self.pixels if cache else None)
        scores=self.scores(features)
        if not self.context:
            return boxes,suppress(boxes,sum(scores)/len(scores))
        a=self.arrays
        rich,prior=contextualize(sample.image,boxes,features,gray,scores)
        x=np.clip((rich-a['mean'])/a['std'],-7,7)
        x=silu(self.layer(norm,self.layer(linear,x,'trunk.0'),'trunk.1'))
        x=silu(self.layer(norm,self.layer(linear,x,'trunk.4'),'trunk.5'))
        logits=prior+self.layer(linear,x,'classify')
        score=softmax(np.float32(a['mix'])*logits+np.float32(1-a['mix'])*prior)
        offset=np.float32(a['refinement']*.35)*np.tanh(self.layer(linear,x,'offset'))
        return boxes,suppress(refine_boxes(boxes,offset,sample.image.shape),score)

def make_predictor(directory):
    engines={}
    def get(profile):
        if profile not in ('desktop','web','detail','context','dense'):
            profile='desktop'
        if profile not in engines:
            if profile=='dense':
                cfg=json.loads((directory.parent/'context-selector/dense/selection.json').read_text())['config']
                engines[profile]=TiledEngine(None,cfg,get('context'))
            else:
                engines[profile]=CompactEngine(directory/(profile+'.npz'))
        return engines[profile]
    return get


def worker(directory, cache_enabled=False):
    from hashlib import sha256

    get=make_predictor(directory)
    cache={}
    for line in sys.stdin:
        request=json.loads(line)
        try:
            image=Path(request['path'])
            profile,threshold,appearance=request.get('profile'),request.get('threshold'),request.get('appearance',False)
            key=None
            if cache_enabled:
                # The Windows scanner reuses scratch paths across frames.
                frame=request['key'] if 'key' in request else sha256(image.read_bytes()).hexdigest()
                if frame is not None:
                    key=(frame,profile,threshold,appearance)
            if key in cache and not request.get('refresh'):
                cached=cache.pop(key)
                cache[key]=cached
                result=dict(cached,cached=True,ms=0)
            else:
                result=get(profile).geometry(image,threshold,appearance)
                if key is not None:
                    cache.pop(key,None)
                    cache[key]=result
                    if len(cache)>8:
                        del cache[next(iter(cache))]
            response={'result':result}
        except Exception as error:
            response={'error':str(error)}
        print(json.dumps({'id':request['id'],**response}),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--cache',action='store_true')
    args=parser.parse_args()
    worker(args.directory,args.cache)
