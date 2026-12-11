"""Check exported network precision, native feature parity and cache invalidation on real frame sequences."""
import json
from pathlib import Path
import numpy as np
from compact_model import CompactEngine
from context_selector import ContextEngine
from visual_model import Engine
from context_geometry import relationships
from geometry_core import feature_matrix,propose,read_sample,text_contrast
from export_selector import PROFILES
import geometry_accel

def physical(result):
    return sorted(json.dumps({k:v for k,v in b.items() if k not in ("id","confidence")},sort_keys=True)
                  for b in result["labels"])

def check():
    pages=sorted(Path("corpus/public-final/validation").glob("*/screenshot.png"))
    g=np.random.default_rng(14321)
    max_error=0
    for p in pages:
        sample,_=read_sample(p)
        boxes,gray=propose(sample.image,True)
        probs=g.uniform(size=(len(boxes),3)).astype(np.float32)
        probs/=probs.sum(axis=1,keepdims=True)
        features=feature_matrix(sample.image,gray,boxes)
        relations=relationships(boxes,probs)
        native=geometry_accel._library
        try:
            geometry_accel._library=None
            ref=feature_matrix(sample.image,gray,boxes)
            np.testing.assert_array_equal(features,ref)
            np.testing.assert_allclose(relations,relationships(boxes,probs),rtol=2e-6,atol=2e-6)
        finally:
            geometry_accel._library=native
    for name,folder in PROFILES.items():
        old=(ContextEngine if name=="context" else Engine)(Path("runs")/folder/"selector.pt")
        compact=CompactEngine(Path("runs/compact")/(name+".npz"))
        for p in pages:
            sample,_=read_sample(p)
            truth=old.process(sample)[1]
            actual=compact.process(sample,cache=False)[1]
            # Numerical ties may change proposal order. Compare probability vectors directly.
            boxes,gray=propose(sample.image,compact.paragraphs)
            desc=feature_matrix(sample.image,gray,boxes)
            from visual_model import probabilities
            members=old.teachers if name=="context" else old.members
            for scores,teacher in zip(compact.scores(desc),members):
                reference=probabilities(*teacher,desc)
                np.testing.assert_allclose(scores,reference,atol=5e-6,rtol=2e-6)
                max_error=max(max_error,float(abs(scores-reference).max()))
            def coords(rows):
                return {tuple(row[:5]):float(row[5]) for row in rows if row[5]>.35}
            a,b=coords(truth),coords(actual)
            if set(a)!=set(b):
                raise AssertionError(f"{name} {p.parent.name}: changed {len(a.keys()^b.keys())} thresholded boxes")
            for key in a:
                assert abs(a[key]-b[key])<.00002
    count=0
    for directory in sorted(Path("corpus/motion-v1/validation").glob("*site*")):
        m=CompactEngine("runs/compact/desktop.npz");cache={}
        for p in sorted(directory.glob("*.png")):
            sample,_=read_sample(p)
            gray,res=text_contrast(sample.image,cache)
            np.testing.assert_array_equal(res,text_contrast(sample.image)[1])
            expected=physical(CompactEngine("runs/compact/desktop.npz").geometry(p,.86,True))
            assert physical(m.geometry(p,.86,True))==expected,p
            count+=1
    print(json.dumps(dict(raw_pages=len(pages),profiles=len(PROFILES),motion_frames=count,max_probability_error=max_error)))

if __name__=="__main__":
    check()
