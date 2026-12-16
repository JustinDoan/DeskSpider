"""Fit a small strand-ranking network to coverage gains on procedurally rolled-out webs."""
import json
import sys
from pathlib import Path
import numpy as np

name = sys.argv[1] if len(sys.argv)>1 else "weave"
out = Path("runs/quiet-web" if name=="quiet" else "runs/mica-weave")
features = {"frame":14,"corner":10,"weave":14,"quiet":14,"orb":10,"compactOrb":10,"scaffold":20}[name]
data = np.fromfile(out / (name + "-examples.f32"), dtype=np.float32).reshape(-1, features + 1)
if not len(data) or not np.isfinite(data).all():
    raise ValueError("training data must contain finite examples")
x = data[:, :-1]
# Retain ordering within each set of alternatives, including small late-stage gains.
y = data[:, -1:] if name != "weave" else np.log1p(data[:, -1:] * 20)
rng = np.random.default_rng(71219)
mean, scale = x.mean(0), x.std(0).clip(.01)
x = (x - mean) / scale
w = rng.normal(0, .22, (features, 20)).astype("f")
b = np.zeros(20, "f")
v = rng.normal(0, .2, (20, 1)).astype("f")
c = np.zeros(1, "f")
params = [w,b,v,c]
first = [np.zeros_like(p) for p in params]
second = [np.zeros_like(p) for p in params]
tick = 0
for epoch in range(22):
    indices = rng.permutation(len(y))
    for start in range(0, len(y), 512):
        batch = indices[start:start+512]
        values = x[batch]
        hidden = np.tanh(values @ w + b)
        error = (hidden @ v + c - y[batch]) / len(batch)
        delta = (error @ v.T) * (1 - hidden**2)
        tick += 1
        for p,m,s,g in zip(params,first,second,[values.T @ delta,delta.sum(0),hidden.T @ error,error.sum(0)]):
            m *= .9
            m += .1*g
            s *= .999
            s += .001*g*g
            p -= .002 * (m/(1-.9**tick)) / (np.sqrt(s/(1-.999**tick))+1e-7)
w = w / scale[:,None]
b = b - mean @ w
pack = lambda a: np.asarray(a).astype(float).round(7).tolist()
actor = dict(hidden=pack(np.column_stack((w.T,b))), out=pack(v[:,0]), bias=float(c[0]))
Path(f"dist/{name}-weights.js").write_text(f"export const {name}Weights="+json.dumps(actor,separators=(",",":"),allow_nan=False)+";\n")
(out / (name + "-training.json")).write_text(json.dumps(dict(examples=len(x),epochs=22,inputs=features,hidden=20,seed=71219),indent=2))
print("Exported trained actor",len(x), "examples")
