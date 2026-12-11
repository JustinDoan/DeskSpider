"""Train with PufferLib's clean_pufferl (2.0 branch, revision 9e1c5c3).

Put that checkout on PYTHONPATH, compile its c_gae extension, and provide Node
on PATH (or set NODE). Run from the project root with CUDA PyTorch installed.
"""
import argparse
import ast
import configparser
import json
import os
from pathlib import Path
import subprocess
import time

import clean_pufferl
import gymnasium
import numpy as np
import pufferlib
import torch
from torch import nn
from torch.distributions import Categorical


class SpiderCourt(pufferlib.PufferEnv):
    def __init__(self, count, mix_desktops, procedural_hunts=False):
        self.procedural_hunts = procedural_hunts
        self.mix_desktops = mix_desktops
        self.num_agents = count
        self.single_observation_space = gymnasium.spaces.Box(-1, 1, (16,), np.float32)
        self.single_action_space = gymnasium.spaces.Discrete(12)
        self.process = None
        self.completed = self.caught = 0
        super().__init__()

    def reset(self, seed=None):
        self.close()
        self.process = subprocess.Popen(
            [os.environ.get("NODE", "node"), "tools/spider_puffer_env.mjs",
             str(self.num_agents), str(seed or 0)] + (["--mix-desktops"] if self.mix_desktops else []) +
            (["--procedural-hunts"] if self.procedural_hunts else []), stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.read()
        return self.observations, []

    def read(self):
        size = self.num_agents * 19 * 4
        raw = self.process.stdout.read(size)
        if len(raw) != size:
            raise RuntimeError("Spider physics worker closed its output")
        batch = np.frombuffer(raw, dtype="float32").reshape(self.num_agents, 19)
        self.observations[:] = batch[:, :16]
        self.rewards[:] = batch[:, 16]
        self.terminals[:] = batch[:, 17]
        self.completed += int(self.terminals.sum())
        self.caught += int(batch[:, 18].sum())

    def step(self, actions):
        self.process.stdin.write(np.asarray(actions, dtype=np.uint8).tobytes())
        self.process.stdin.flush()
        self.read()
        return self.observations, self.rewards, self.terminals, self.truncations, []

    def close(self):
        if self.process:
            self.process.stdin.close()
            self.process.wait(timeout=10)
            self.process.stdout.close()
            self.process = None


class ActorCritic(nn.Module):
    def __init__(self):
        super().__init__()
        self.actor = nn.Sequential(nn.Linear(16, 48), nn.Tanh(), nn.Linear(48, 12))
        self.critic = nn.Sequential(nn.Linear(16, 64), nn.Tanh(), nn.Linear(64, 1))

    def forward(self, obs, action=None):
        policy = Categorical(logits=self.actor(obs))
        action = policy.sample() if action is None else action.long().reshape(-1)
        return action, policy.log_prob(action), policy.entropy(), self.critic(obs)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--steps", type=int, default=4194304)
    parser.add_argument("--envs", type=int, default=256)
    parser.add_argument("--seed", type=int, default=48913)
    parser.add_argument("--output", type=Path, default=Path("runs/mica-corners"))
    parser.add_argument("--procedural-hunts", action="store_true")
    parser.add_argument("--mix-desktops", action="store_true")
    parser.add_argument("--initial-actor", type=Path)
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    defaults = configparser.ConfigParser()
    defaults.read(Path(clean_pufferl.__file__).parent / "config/default.ini")
    config = {}
    for k, v in defaults["train"].items():
        try:
            config[k] = ast.literal_eval(v)
        except (ValueError, SyntaxError):
            config[k] = v
    config.update(env="Mica corners", seed=args.seed, total_timesteps=args.steps,
                  batch_size=8192, minibatch_size=1024, bptt_horizon=16,
                  learning_rate=.0011, ent_coef=.014, update_epochs=3, exp_id="checkpoints",
                  checkpoint_interval=512, data_dir=str(args.output))
    torch.manual_seed(args.seed)
    env = SpiderCourt(args.envs, args.mix_desktops, args.procedural_hunts)
    actor = ActorCritic().cuda()
    if args.initial_actor:
        layers = iter(json.loads(args.initial_actor.read_text()))
        for layer in actor.actor:
            if isinstance(layer, nn.Linear):
                state = next(layers)
                layer.load_state_dict({k: torch.tensor(v) for k, v in state.items()})
        config["learning_rate"] = .00065
    run = clean_pufferl.create(pufferlib.namespace(**config), env, actor)
    start = time.monotonic()
    try:
        while run.global_step < args.steps:
            clean_pufferl.evaluate(run)
            clean_pufferl.train(run)
            if run.epoch % 64 == 0 or run.global_step >= args.steps:
                layers = [{"weight": layer.weight.detach().cpu().tolist(),
                           "bias": layer.bias.detach().cpu().tolist()}
                          for layer in actor.actor if isinstance(layer, nn.Linear)]
                (args.output / "actor.json").write_text(json.dumps(layers, separators=(",", ":")))
                report = dict(decisions=int(run.global_step), episodes=env.completed, pickups=env.caught,
                              seed=args.seed, environments=args.envs, mixed_desktops=args.mix_desktops, procedural_hunts=args.procedural_hunts,
                              initial_actor=str(args.initial_actor) if args.initial_actor else None,
                              seconds=round(time.monotonic()-start, 2),
                              gpu=torch.cuda.get_device_name(), trainer="PufferLib clean_pufferl 9e1c5c3")
                (args.output / "training.json").write_text(json.dumps(report, indent=2))
    finally:
        clean_pufferl.close(run)


if __name__ == "__main__":
    main()
