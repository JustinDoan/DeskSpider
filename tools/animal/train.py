"""Synchronous PPO. One decision is one sampled action and one lane transition."""
import argparse
import atexit
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch import nn
from env import AnimalEnv, SPECIES


def evaluate(env, policy, device, seed, steps=960, sample=False):
    torch.manual_seed(seed)
    obs, _ = env.reset(seed)
    rng = np.random.default_rng(seed)
    counts = np.zeros(env.single_action_space.n, np.int64)
    with torch.no_grad():
        for _ in range(steps):
            if policy is None:
                a = rng.integers(len(counts), size=len(obs), dtype=np.int32)
            else:
                logits = policy(torch.as_tensor(obs, device=device))[:, :-1]
                if sample:
                    logits = logits - torch.empty_like(logits).exponential_().log_()
                a = logits.argmax(1).cpu().numpy()
            counts += np.bincount(a, minlength=len(counts))
            env.step(a)
    return dict(zip(env.names, env.events.mean(axis=0).tolist()), actions=counts.tolist())


def advantages(reward, done, value, bootstrap, discount=.99, trace=.95):
    adv = torch.empty_like(reward)
    carry = torch.zeros_like(bootstrap)
    for i in reversed(range(len(reward))):
        carry = reward[i] - value[i] + discount*(~done[i])*(bootstrap + trace*carry)
        adv[i] = carry
        bootstrap = value[i]
    return adv


def export(model, path, species):
    layers = [dict(weight=m.weight.detach().cpu().tolist(), bias=m.bias.detach().cpu().tolist())
              for m in model if isinstance(m, nn.Linear)]
    for key in ("weight", "bias"):
        layers[-1][key].pop()  # critic
    path.write_text(json.dumps(dict(species=species, version=1, layers=layers)))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--species", choices=SPECIES, default="mica")
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--device", default="cuda")
    p.add_argument("--initial", type=Path, help="initialize from a local checkpoint.pt")
    p.add_argument("--desktop", action="store_true", help="real JS Mica sessions, threads sets worker count")
    defaults = dict(envs=16384, threads=4, updates=64, horizon=32, lr=.002,
                    epochs=2, minibatch=32768, seed=48913, hidden=64)
    for name, default in defaults.items():
        p.add_argument("--"+name, type=type(default), default=argparse.SUPPRESS)
    args = p.parse_args()
    if args.desktop:
        # Smaller cohorts suit the much heavier desktop simulation.
        defaults.update(envs=24,horizon=64,minibatch=512,updates=15,lr=.0001)
    for key, default in defaults.items():
        vars(args).setdefault(key,default)
    n, h, mb, device = args.envs, args.horizon, args.minibatch, args.device
    size = n*h
    if min(n,h,mb,args.updates,args.epochs,args.hidden) < 1 or size%mb or size<2:
        p.error("positive dimensions and whole minibatches required")
    args.output.mkdir(parents=True, exist_ok=False)
    torch.manual_seed(args.seed)
    torch.set_float32_matmul_precision("high")
    torch.set_num_threads(2)
    if args.desktop:
        from desktop_env import DesktopEnv
        if args.species != "mica":
            p.error("the desktop backend currently supports Mica only")
        env = DesktopEnv(n, args.threads)
    else:
        env = AnimalEnv(n, args.species, args.threads)
    dim, k = env.single_observation_space.shape[0], int(env.single_action_space.n)
    model = nn.Sequential(nn.Linear(dim,args.hidden), nn.Tanh(), nn.Linear(args.hidden,k+1)).to(device)
    if args.initial:
        model.load_state_dict(torch.load(args.initial,map_location=device,weights_only=True)["model"])
    opt = torch.optim.Adam(model.parameters(), lr=args.lr, eps=1e-5, fused=device=="cuda")
    atexit.register(env.close)
    obs, _ = env.reset(args.seed)
    states = torch.empty((h,n,dim), device=device)
    actions = torch.empty((h,n), device=device, dtype=torch.long)
    values, logp, rewards = torch.empty((3,h,n),device=device)
    done = torch.empty((h,n),device=device,dtype=torch.bool)
    noise = torch.empty((n,k), device=device)
    durations = []
    rollout = []
    def sync():
        if device.startswith("cuda"):
            torch.cuda.synchronize()
    for update in range(args.updates):
        sync()
        start = time.perf_counter()
        with torch.no_grad():
            for t in range(h):
                states[t].copy_(torch.from_numpy(obs))
                out = model(states[t])
                values[t].copy_(out[:, -1])
                lp = out[:, :-1].log_softmax(-1)
                # Gumbel-max, no per-lane Python calls or categorical validation.
                a = (lp-noise.exponential_().log_()).argmax(1)
                actions[t].copy_(a)
                logp[t].copy_(lp.gather(1,a[:,None]).squeeze(1))
                obs, r, d, _, _ = env.step(a.int().cpu().numpy())
                rewards[t].copy_(torch.from_numpy(r))
                done[t].copy_(torch.from_numpy(d))
            bootstrap = model(torch.as_tensor(obs, device=device))[:, -1]
            sync()
            mid = time.perf_counter()
            adv = advantages(rewards, done, values, bootstrap)
            returns = (adv+values).flatten()
            adv = ((adv-adv.mean())/(adv.std()+1e-8)).flatten()
        for _ in range(args.epochs):
            for ids in torch.randperm(size,device=device).split(mb):
                out = model(states.view(size,dim)[ids])
                lp = out[:, :-1].log_softmax(-1)
                selected = lp.gather(1,actions.flatten()[ids,None]).squeeze(1)
                ratio = (selected-logp.flatten()[ids]).exp()
                gain = adv[ids]
                actor = -torch.minimum(gain*ratio, gain*ratio.clamp(.8,1.2)).mean()
                critic = (out[:, -1]-returns[ids]).square().mean()
                entropy = -(lp.exp()*lp).sum(-1).mean()
                loss = actor + .5*critic - .012*entropy
                opt.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), .5)
                opt.step()
        sync()
        durations.append(time.perf_counter()-start)
        rollout.append(mid-start)
        if update%16==0 or update==args.updates-1:
            print(update+1, "SPS", round(size/durations[-1]), "reward", rewards.mean().item(),
                  "entropy", entropy.item(), flush=True)
    if not all(torch.isfinite(v).all() for v in model.parameters()):
        raise ValueError("nonfinite weights")
    skip = min(3,args.updates//4)
    report = dict(config=vars(args), decisions=size*args.updates,
                  training_sps=size*args.updates/sum(durations),
                  steady_sps=size*(args.updates-skip)/sum(durations[skip:]),
                  rollout_sps=size*(args.updates-skip)/sum(rollout[skip:]),
                  seconds=durations, warmup_updates=skip)
    export(model, args.output/"actor.json", args.species)
    torch.save(dict(model=model.state_dict(), optimizer=opt.state_dict()), args.output/"checkpoint.pt")
    env.close()
    if args.desktop:
        report["completed_session_totals"] = dict(zip(env.names,env.events.sum(axis=0).tolist()))
        report["completed_sessions"] = n*((args.updates*h)//960)
    else:
        test = AnimalEnv(1024,args.species,args.threads)
        for name, policy in [("random",None), ("greedy",model), ("sampled",model)]:
            report[name] = evaluate(test, policy, device, args.seed+100003, sample=name=="sampled")
    result = json.dumps(report, default=str, indent=2)
    (args.output/"report.json").write_text(result)
    print(result)


if __name__ == "__main__":
    main()
