"""PPO with batched copies of the live game and a CUDA actor/critic."""
import argparse
import copy
import json
from pathlib import Path
import subprocess
from time import perf_counter

import numpy as np
import torch
from torch import nn
from torch.distributions import Categorical

parser = argparse.ArgumentParser()
parser.add_argument("--updates", type=int, default=120)
parser.add_argument("--envs", type=int, default=128)
parser.add_argument("--export", action="store_true", help="export the trained policy for the game")
parser.add_argument("--sprint", action="store_true", help="extend the detour policy with ground sprint and sprint-jump inputs")
parser.add_argument("--detours", action="store_true", help="fine-tune on a mixed run-up and detour curriculum")
args = parser.parse_args()
root = Path("runs/coin-policy")
device = torch.device("cuda")
torch.manual_seed(23894)
torch.set_float32_matmul_precision("high")
actor = nn.Sequential(nn.Linear(26,48),nn.ReLU(),nn.Linear(48,32),nn.ReLU(),nn.Linear(32,9)).to(device)
if args.sprint:
    args.detours = True
    actor.load_state_dict(torch.load(Path("runs/detours/ppo.pt"),weights_only=True))
    old_head=actor[-1]
    actor[-1]=nn.Linear(32,18).to(device)
    with torch.no_grad():
        actor[-1].weight.copy_(old_head.weight.repeat(2,1))
        actor[-1].bias.copy_(old_head.bias.repeat(2))
        actor[-1].bias[9:] -= .8
else:
    actor.load_state_dict(torch.load(root / ("ppo.pt" if args.detours else "best.pt"), weights_only=True))
if args.detours:
    root = Path("runs/sprint" if args.sprint else "runs/detours")
    root.mkdir(parents=True, exist_ok=True)
teacher = copy.deepcopy(actor).eval().requires_grad_(False)
critic = nn.Sequential(nn.Linear(26,64),nn.Tanh(),nn.Linear(64,32),nn.Tanh(),nn.Linear(32,1)).to(device)
optimizer = torch.optim.Adam([{"params":actor.parameters(),"lr":.00028},{"params":critic.parameters(),"lr":.001}])
horizon, n = 32, args.envs

def dist(model, obs):
    logits = model(obs)
    jump = (obs[...,6]>0) | (obs[...,7]!=0) | (obs[...,8]>0)
    cut = obs[...,5]<-.46
    mask = torch.stack([torch.ones_like(jump),jump,cut], -1).repeat_interleave(3, -1)
    if logits.shape[-1]==18:
        sprint=mask.clone()
        sprint[...,1::3]=False
        mask=torch.cat((mask,sprint),-1)
    return Categorical(logits=logits.masked_fill(~mask, -1e6))

def read(env):
    size = n*29*4
    data = env.stdout.read(size)
    if len(data)!=size:
        raise RuntimeError("The physics environment stopped before returning a batch")
    return torch.from_numpy(np.frombuffer(data, dtype=np.float32).copy().reshape(n,29)).to(device)

env = subprocess.Popen(["node","tools/coin_rl_env.mjs",str(n)]+(["--detours"] if args.detours else []),stdin=subprocess.PIPE,stdout=subprocess.PIPE)
history = []
start = perf_counter()
try:
    state = read(env)[:,:26]
    for update in range(args.updates):
        obs, acts, logs, vals, rewards, dones, hits = [], [], [], [], [], [], []
        with torch.no_grad():
            for t in range(horizon):
                obs.append(state)
                policy = dist(actor,state)
                action = policy.sample()
                acts.append(action)
                logs.append(policy.log_prob(action))
                vals.append(critic(state).squeeze(-1))
                env.stdin.write(action.cpu().numpy().astype("uint8").tobytes())
                env.stdin.flush()
                reply = read(env)
                state = reply[:,:26]
                rewards.append(reply[:,26]); dones.append(reply[:,27]); hits.append(reply[:,28])
            future = critic(state).squeeze(-1)
            adv = torch.zeros((horizon,n), device=device)
            carry = torch.zeros_like(future)
            for t in reversed(range(horizon)):
                live = 1-dones[t]
                delta = rewards[t]+.99*live*future-vals[t]
                carry = delta+.99*.95*live*carry
                adv[t] = carry
                future = vals[t]
            returns = (adv+torch.stack(vals)).flatten()
            adv = adv.flatten()
            adv = (adv-adv.mean())/(adv.std()+1e-8)
            x, a, old = torch.cat(obs), torch.cat(acts), torch.cat(logs)
        for epoch in range(3):
            for ids in torch.randperm(n*horizon,device=device).split(512):
                p = dist(actor,x[ids])
                ratio = (p.log_prob(a[ids])-old[ids]).exp()
                advantage = adv[ids]
                gain = torch.minimum(ratio*advantage, ratio.clamp(.8,1.2)*advantage).mean()
                value_loss = nn.functional.smooth_l1_loss(critic(x[ids]).squeeze(-1),returns[ids])
                anchor = torch.distributions.kl_divergence(p,dist(teacher,x[ids])).mean()
                loss = -gain+.5*value_loss+.035*anchor-.008*p.entropy().mean()
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(list(actor.parameters())+list(critic.parameters()),1.)
                optimizer.step()
        history.append({"completed":int(torch.stack(dones).sum()),"collected":int(torch.stack(hits).sum())})
        if (update+1)%30==0: print("PPO update",update+1,flush=True)
finally:
    env.stdin.close()
    env.wait(timeout=10)

torch.cuda.synchronize()
seconds=perf_counter()-start
torch.save(actor.state_dict(),root/"ppo.pt")
layers=[{"weight":l.weight.detach().cpu().tolist(),"bias":l.bias.detach().cpu().tolist()} for l in actor if isinstance(l,nn.Linear)]
(root/"ppo.json").write_text(json.dumps(layers,separators=(",",":")))
if args.export:
    def shorten(v):
        return [shorten(k) for k in v] if isinstance(v, list) else round(v,6)
    compact = [{k:shorten(v) for k,v in layer.items()} for layer in layers]
    Path("dist/coin-detour-weights.js" if args.detours else "dist/coin-ppo-weights.js").write_text(
        "// Generated by tools/train_coin_ppo.py --export\nexport const ppo = " +
        json.dumps(compact,separators=(",",":"))+";\n", encoding="utf8")
summary=dict(device=torch.cuda.get_device_name(),environments=n,updates=args.updates,
             decisions=args.updates*n*horizon,seconds=seconds,
             completed=sum(h["completed"] for h in history),collected=sum(h["collected"] for h in history),
             peakAllocatedMiB=torch.cuda.max_memory_allocated()/2**20)
(root/"ppo-run.json").write_text(json.dumps({"summary":summary,"updates":history},indent=2))
print(json.dumps(summary,indent=2))
