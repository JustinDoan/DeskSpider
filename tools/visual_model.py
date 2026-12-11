"""Train and run a learned selector for screenshot rectangles and text groups."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
from time import perf_counter

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch
from torch import nn
import torch.nn.functional as F

from geometry_core import (SIZE, MODES, ASPECT_COUNTS, FEATURES, read_sample, bounding_candidates, glyph_candidates, select_unique,
                           paragraph_candidates, propose, pooled, clip, feature_matrix, suppress, long_text_ledges, GeometryEngine)
from train_boxes import Sample, average_precision, choose_threshold, evaluate, iou


def prepare(sample, paragraphs=False):
    proposals,gray = propose(sample.image, paragraphs)
    features = feature_matrix(sample.image,gray,proposals)
    target = np.zeros((len(proposals),3),dtype=np.float32)
    overlaps = np.zeros(len(proposals),dtype=np.float32)
    if len(sample.boxes):
        intersections = np.stack([iou(box,proposals) for box in sample.boxes])
        guessed = intersections.argmax(0)
        overlaps = intersections.max(0)
        accepted = overlaps >= .48
        target[:,0] = 1
        indices = np.flatnonzero(accepted)
        quality = .58+.42*overlaps[indices]
        target[indices,0] = 1-quality
        target[indices,sample.boxes[guessed[indices],4].astype(int)+1] = quality
    else:
        target[:,0] = 1
    return proposals,features,target,overlaps


def cached_job(path, paragraphs=False):
    item = json.loads(path.read_text(encoding="utf-8"))
    sample,_ = read_sample(path.with_name("screenshot.png"),item)
    return sample,prepare(sample, paragraphs)


class Selector(nn.Module):
    def __init__(self, count):
        super().__init__()
        self.network = nn.Sequential(nn.Linear(count,80),nn.LayerNorm(80),nn.SiLU(),nn.Dropout(.09),
                                     nn.Linear(80,48),nn.SiLU(),nn.Linear(48,3))

    def forward(self, descriptors):
        return self.network(descriptors)


def probabilities(model,mean,std,features):
    if not len(features):
        return np.empty((0,3),dtype=np.float32)
    with torch.inference_mode():
        return model(((torch.from_numpy(features)-mean)/std).clamp(-8,8)).softmax(1).numpy()


def coverage(samples,prepared):
    matched,total = 0,0
    for sample,(boxes,_,_,_) in zip(samples,prepared):
        matched += sum(np.any(iou(truth,boxes)>=.5) for truth in sample.boxes)
        total += len(sample.boxes)
    return matched/max(1,total)


def train(args):
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    torch.set_num_threads(4)
    sources = [args.corpus, *args.add_train, *args.focus_corpus]
    train_paths = [path for source in sources for path in sorted(source.glob("train/*/labels.json"))]
    validation_paths = sorted(args.corpus.glob("validation/*/labels.json"))
    if not train_paths or not validation_paths:
        raise RuntimeError("Generate the procedural train and validation scenes first.")
    args.output.mkdir(parents=True,exist_ok=False)
    started = perf_counter()
    print(f"Extracting proposals from {len(train_paths)} training and {len(validation_paths)} validation screenshots",flush=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        prepared = list(pool.map(lambda path: cached_job(path,args.paragraphs),train_paths+validation_paths))
    train_pairs,validation_pairs = prepared[:len(train_paths)],prepared[len(train_paths):]
    x = np.concatenate([entry[1][1] for entry in train_pairs])
    y = np.concatenate([entry[1][2] for entry in train_pairs])
    mean = torch.from_numpy(x.mean(0))
    std = torch.from_numpy(x.std(0).clip(.001))
    xt = ((torch.from_numpy(x)-mean)/std).clamp(-8,8)
    yt = torch.from_numpy(y)
    model = Selector(x.shape[1])
    optimizer = torch.optim.AdamW(model.parameters(),lr=.0018,weight_decay=.002)
    get = np.flatnonzero(y[:,0]<1)
    reject = np.flatnonzero(y[:,0]==1)
    if len(get)==0 or len(reject)==0:
        raise RuntimeError("Training needs both accepted and rejected proposals.")
    focus = np.repeat([path.parents[2] in args.focus_corpus for path in train_paths],
                      [len(pair[1][1]) for pair in train_pairs])
    focus_pos,focus_neg = get[focus[get]],reject[focus[reject]]
    if args.focus_corpus and (not len(focus_pos) or not len(focus_neg)):
        raise ValueError("Focused corpora need both positive and negative proposals.")
    for step in range(1,args.steps+1):
        if args.focus_corpus:
            batch = np.r_[rng.choice(get,195),rng.choice(focus_pos,55),
                          rng.choice(reject,405),rng.choice(focus_neg,113)]
        else:
            batch = np.r_[rng.choice(get,250),rng.choice(reject,518)]
        output = model(xt[batch])
        desired = yt[batch]
        log = F.log_softmax(output,1)
        # Give the underrepresented enterable class a little extra weight.
        weights = torch.tensor([1.,1.,1.25])
        weighted = -(desired*log*weights).sum(1)
        optimizer.zero_grad(set_to_none=True)
        weighted.mean().backward()
        optimizer.step()
        if step in (1,args.steps) or step%300==0:
            print(f"Step {step}/{args.steps} loss={weighted.mean().item():.3f}",flush=True)
    model.eval()
    valid,valid_prepared = zip(*validation_pairs)
    predictions = [suppress(boxes,probabilities(model,mean,std,desc)) for boxes,desc,_,_ in valid_prepared]
    threshold = choose_threshold(valid,predictions)
    metrics = {
        "model":"procedural screenshot proposal selector", "parameters":sum(param.numel() for param in model.parameters()),
        "paragraphs":args.paragraphs,"focus_corpora":[str(path) for path in args.focus_corpus],
        "resolution":SIZE,"seed":args.seed,"train_screens":len(train_paths),"validation_screens":len(validation_paths),
        "train_boxes":sum(len(sample.boxes) for sample,_ in train_pairs),"train_proposals":len(x),
        "positive_proposals":len(get),"train_seconds_including_proposals":perf_counter()-started,
        "validation_candidate_coverage_at_50":coverage(valid,valid_prepared),
        "procedural_validation":evaluate(valid,predictions,threshold),
    }
    torch.save({"paragraphs":args.paragraphs,"state":model.state_dict(),"mean":mean,"std":std,"threshold":threshold},args.output/"selector.pt")
    (args.output/"metrics.json").write_text(json.dumps(metrics,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(metrics,indent=2),flush=True)


class Engine(GeometryEngine):
    def __init__(self,path,contents=None):
        torch.set_num_threads(2)
        if contents is None:
            contents = torch.load(path,map_location="cpu",weights_only=True)
        self.paragraphs = contents.get("paragraphs",False)
        self.threshold = contents["threshold"]
        self.members = []
        for member in contents.get("members",[contents]):
            model = Selector(member["mean"].numel())
            model.load_state_dict(member["state"])
            model.eval()
            self.members.append((model,member["mean"],member["std"]))

    def score(self,features):
        scores = [probabilities(*member,features) for member in self.members]
        return sum(scores)/len(scores) if len(scores)>1 else scores[0]

def blend(args):
    """Average independently trained selectors while sharing a single extraction pass."""
    members = [torch.load(path,map_location="cpu",weights_only=True) for path in args.models]
    args.output.mkdir(parents=True,exist_ok=False)
    torch.save(dict(members=members,paragraphs=any(m.get("paragraphs",False) for m in members),
                    threshold=args.threshold),args.output/"selector.pt")


def worker(args):
    contents = torch.load(args.model,map_location="cpu",weights_only=True)
    if "head" in contents and "teachers" in contents:
        from context_selector import ContextEngine
        engine = ContextEngine(args.model,contents)
    else:
        engine = Engine(args.model,contents)
    del contents
    engines = {"desktop": engine}
    profiles = {"web": args.web_model, "detail": args.detail_model, "context": args.context_model}
    def model_for(profile):
        if profile in engines:
            return engines[profile]
        if profile == "dense" and args.context_model and args.dense_config:
            from tiled_selector import TiledEngine
            config = json.loads(args.dense_config.read_text(encoding="utf-8"))["config"]
            engines[profile] = TiledEngine(args.context_model,config,model_for("context"))
        elif profile == "context" and profiles.get(profile):
            from context_selector import ContextEngine
            engines[profile] = ContextEngine(profiles[profile])
        elif profiles.get(profile):
            engines[profile] = Engine(profiles[profile])
        return engines.get(profile,engine)

    for line in sys.stdin:
        request = json.loads(line)
        try:
            chosen = model_for(request.get("profile", "desktop"))
            result = chosen.geometry(Path(request["path"]),request.get("threshold"),request.get("appearance",False))
            print(json.dumps({"id":request["id"],"result":result}),flush=True)
        except Exception as error:
            print(json.dumps({"id":request["id"],"error":str(error)}),flush=True)


def overlay(sample,predicted,threshold,path):
    width,height = SIZE
    image = Image.new("RGB",(width*2,height+36),"#111923")
    caption = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",16)
    for i,(title,boxes) in enumerate((("Your labels",sample.boxes),("Procedural-trained model",predicted[predicted[:,5]>=threshold]))):
        image.paste(Image.fromarray(sample.image),(i*width,36))
        draw = ImageDraw.Draw(image)
        draw.text((i*width+12,7),title+"  "+str(len(boxes)),"#e7effb",font=caption)
        for x1,y1,x2,y2,mode,*_ in boxes:
            draw.rectangle((i*width+x1,36+y1,i*width+x2,36+y2),outline="#62e6d9" if mode else "#ffaf68",width=2)
    image.save(path)


def benchmark(args):
    engine = Engine(args.model)
    items = [path for path in args.dataset.glob("*/labels.json")]
    sets = {"hand_labeled_synthetic":[], "hand_labeled_real":[]}
    for path in items:
        metadata = json.loads(path.read_text(encoding="utf-8"))
        if metadata.get("reviewed",False):
            sample,_ = read_sample(path.with_name("screenshot.png"),metadata)
            key = "hand_labeled_synthetic" if metadata["filename"].startswith("Synthetic") else "hand_labeled_real"
            sets[key].append(sample)
    results = {}
    for title,samples in sets.items():
        if not samples:
            continue
        measured = [engine.process(sample) for sample in samples]
        proposals,predicted = zip(*measured)
        throughput = []
        for _ in range(3):
            for sample in samples:
                begin = perf_counter()
                engine.process(sample)
                throughput.append((perf_counter()-begin)*1000)
        results[title] = evaluate(samples,predicted,engine.threshold)
        results[title]["screenshots"] = len(samples)
        results[title]["proposal_coverage_at_50"] = sum(sum(np.any(iou(box,coords)>=.5) for box in sample.boxes)
                                                         for sample,coords in zip(samples,proposals))/max(1,sum(len(sample.boxes) for sample in samples))
        results[title]["preprocessed_image_pipeline_median_ms"] = float(np.median(throughput))
        overlay(samples[0],predicted[0],engine.threshold,args.model.parent/(title+".png"))
    (args.model.parent/"benchmark.json").write_text(json.dumps(results,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(results,indent=2),flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True)
    build = sub.add_parser("train")
    build.add_argument("--corpus",type=Path,required=True)
    build.add_argument("--output",type=Path,required=True)
    build.add_argument("--add-train", type=Path, action="append", default=[])
    build.add_argument("--paragraphs", action="store_true")
    build.add_argument("--focus-corpus", type=Path, action="append", default=[])
    build.add_argument("--steps",type=int,default=1600)
    build.add_argument("--seed",type=int,default=469)
    build.set_defaults(run=train)
    for name,run in (("worker",worker),("benchmark",benchmark)):
        entry = sub.add_parser(name)
        entry.add_argument("--model",type=Path,required=True)
        if name=="worker":
            entry.add_argument("--web-model",type=Path)
            entry.add_argument("--detail-model",type=Path)
            entry.add_argument("--context-model",type=Path)
            entry.add_argument("--dense-config",type=Path)
        if name=="benchmark":
            entry.add_argument("--dataset",type=Path,default=Path("dataset"))
        entry.set_defaults(run=run)
    ensemble = sub.add_parser("blend")
    ensemble.add_argument("models",nargs="+",type=Path)
    ensemble.add_argument("--threshold",type=float,required=True)
    ensemble.add_argument("--output",type=Path,required=True)
    ensemble.set_defaults(run=blend)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
