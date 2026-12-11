"""Fit marginal fly interceptions per proposed quiet span on the GPU."""
import json
from pathlib import Path
import numpy as np
import torch
from torch import nn

out = Path("runs/foraging-silk")
data = np.fromfile(out / "forage-examples.f32", np.float32).reshape(-1, 15)
torch.manual_seed(41377)
rows = torch.from_numpy(data).cuda()
x, y = rows[:, :-1], rows[:, -1:]
model = nn.Sequential(nn.Linear(14, 32), nn.Tanh(), nn.Linear(32, 1)).cuda()
opt = torch.optim.AdamW(model.parameters(), lr=.002)
for step in range(5000):
    batch = torch.randint(len(rows), (1024,), device="cuda")
    loss = nn.functional.mse_loss(model(x[batch]), y[batch])
    opt.zero_grad(set_to_none=True)
    loss.backward()
    opt.step()
hidden = torch.cat([model[0].weight, model[0].bias[:, None]], 1)
pack = lambda x: x.detach().cpu().numpy().round(6).tolist()
actor = dict(hidden=pack(hidden), out=pack(model[2].weight[0]), bias=model[2].bias.item())
(out / "forage-actor.json").write_text(json.dumps(actor, separators=(",", ":")))
print(len(rows), "proposals from simulated fly paths")
