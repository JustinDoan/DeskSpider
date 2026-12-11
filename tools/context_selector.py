"""Context-aware local geometry selector. Uses the same proposals and runtime fallback as v7."""
from pathlib import Path

import numpy as np
import torch
from torch import nn

from visual_model import Engine, Selector, feature_matrix, probabilities, propose, suppress
from context_geometry import contextualize, refine_boxes, relationships, visual_surround


class ContextHead(nn.Module):
    def __init__(self, channels):
        super().__init__()
        self.trunk = nn.Sequential(nn.Linear(channels,112),nn.LayerNorm(112),nn.SiLU(),nn.Dropout(.11),
                                   nn.Linear(112,64),nn.LayerNorm(64),nn.SiLU())
        self.classify = nn.Linear(64,3)
        self.offset = nn.Linear(64,4)
        nn.init.zeros_(self.classify.weight)
        nn.init.zeros_(self.classify.bias)
        nn.init.zeros_(self.offset.weight)
        nn.init.zeros_(self.offset.bias)

    def forward(self,x,prior):
        hidden=self.trunk(x)
        return prior+self.classify(hidden),.35*self.offset(hidden).tanh()


def member_score(data,features):
    network,mean,std=data
    return probabilities(network,mean,std,features)


def unpack(member):
    network=Selector(member['mean'].numel())
    network.load_state_dict(member['state'])
    network.eval()
    return network,member['mean'],member['std']


def context_inputs(image,boxes,features,gray,teachers):
    scores=[member_score(t,features) for t in teachers]
    return contextualize(image,boxes,features,gray,scores)


class ContextEngine(Engine):
    def __init__(self,path,cfg=None):
        torch.set_num_threads(2)
        if cfg is None:
            cfg=torch.load(Path(path),map_location="cpu",weights_only=True)
        self.paragraphs=True
        self.threshold=cfg["threshold"]
        self.teachers=[unpack(s) for s in cfg["teachers"]]
        self.head=ContextHead(len(cfg["mean"]))
        self.head.load_state_dict(cfg["head"])
        self.head.eval()
        self.mean,self.std=cfg["mean"],cfg["std"]
        self.mix=cfg["mix"]
        self.refinement=cfg["refinement"]

    def apply(self,features,prior,boxes,shape):
        if not len(boxes): return np.empty((0,6),np.float32)
        with torch.inference_mode():
            xt=((torch.from_numpy(features)-self.mean)/self.std).clamp(-7,7)
            logits,offset=self.head(xt,torch.from_numpy(prior))
            score=(self.mix*logits+(1-self.mix)*torch.from_numpy(prior)).softmax(1).numpy()
        corrected=refine_boxes(boxes,self.refinement*offset.numpy(),shape)
        return suppress(corrected,score)

    def process(self,sample):
        boxes,gray=propose(sample.image,True)
        features=feature_matrix(sample.image,gray,boxes)
        rich,prior=context_inputs(sample.image,boxes,features,gray,self.teachers)
        return boxes,self.apply(rich,prior,boxes,sample.image.shape)
