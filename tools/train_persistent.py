"""PPO over continuing sessions in the desktop physics engine, using its actual stored-prey reward."""
import argparse
import ast
import configparser
import json
import os
import subprocess
from pathlib import Path

import clean_pufferl
import gymnasium
import numpy as np
import pufferlib
import torch
from torch import nn
from torch.distributions import Categorical


class Sessions(pufferlib.PufferEnv):
    def __init__(self, net_reward=False, workers=4, each=4, site_reward=False):
        self.site_reward = site_reward
        self.net_reward = net_reward
        self.workers, self.each = workers, each
        self.num_agents = workers * each
        self.single_observation_space = gymnasium.spaces.Box(0, 1, (12,), np.float32)
        self.single_action_space = gymnasium.spaces.Discrete(4)
        self.processes = []
        self.episodes = self.delivered = self.assisted = 0
        super().__init__()

    def receive(self):
        for i, process in enumerate(self.processes):
            raw = process.stdout.read(64 * self.each)
            if len(raw) != 64 * self.each:
                raise RuntimeError('Desktop session worker stopped')
            row = np.frombuffer(raw, np.float32).reshape(-1, 16)
            ix = slice(i*self.each, (i+1)*self.each)
            self.observations[ix] = row[:, :12]
            self.rewards[ix] = row[:, 12]
            self.terminals[ix] = row[:, 13]
            self.episodes += int(row[:, 13].sum())
            self.delivered += int(row[:, 14].sum())
            self.assisted += int(row[:, 15].sum())

    def reset(self, seed=None):
        self.close()
        for i in range(self.workers):
            self.processes.append(subprocess.Popen([
                os.environ.get('NODE', 'node'), 'tools/persistent_worker.mjs',
                str(self.each), str((seed or 0) + 61753*i)] + (['--net-reward'] if self.net_reward else [])
                + (['--site-reward'] if self.site_reward else []), stdin=subprocess.PIPE, stdout=subprocess.PIPE))
        self.receive()
        return self.observations, []

    def step(self, actions):
        for process, subset in zip(self.processes, np.array_split(actions, self.workers)):
            process.stdin.write(subset.astype(np.uint8).tobytes())
            process.stdin.flush()
        self.receive()
        return self.observations, self.rewards, self.terminals, self.truncations, []

    def close(self):
        for process in self.processes:
            process.stdin.close()
            process.wait(timeout=60)
            process.stdout.close()
        self.processes.clear()


class Policy(nn.Module):
    def __init__(self, available):
        super().__init__()
        self.available = available
        self.actor = nn.Sequential(nn.Linear(12, 32), nn.Tanh(), nn.Linear(32, 4))
        self.critic = nn.Sequential(nn.Linear(12, 48), nn.Tanh(), nn.Linear(48, 1))

    def forward(self, obs, action=None):
        logits = self.actor(obs)
        if self.available:
            logits[:, 2] = logits[:, 2].masked_fill(obs[:, 4] == 0, -1e8)
            logits[:, 3] = logits[:, 3].masked_fill((obs[:, 1] == 0) | (obs[:, 3] == 0), -1e8)
        policy = Categorical(logits=logits)
        action = policy.sample() if action is None else action.long().reshape(-1)
        return action, policy.log_prob(action), policy.entropy(), self.critic(obs)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--steps', type=int, default=16384)
    parser.add_argument('--seed', type=int, default=78131)
    parser.add_argument('--folder', type=Path, default=Path('runs/persistent-hunt'))
    parser.add_argument('--net-reward', action='store_true')
    parser.add_argument('--site-reward', action='store_true')
    parser.add_argument('--available', action='store_true')
    args = parser.parse_args()
    args.folder.mkdir(parents=True, exist_ok=True)
    defaults = configparser.ConfigParser()
    defaults.read(Path(clean_pufferl.__file__).parent / 'config/default.ini')
    config = {}
    for k, v in defaults['train'].items():
        try:
            config[k] = ast.literal_eval(v)
        except (ValueError, SyntaxError):
            config[k] = v
    config.update(env='Mica persistent web hunting', seed=args.seed, total_timesteps=args.steps,
                  batch_size=256, minibatch_size=64, bptt_horizon=8, gamma=.97, gae_lambda=.95,
                  learning_rate=.001, ent_coef=.026, update_epochs=4, exp_id='checkpoints',
                  checkpoint_interval=1024, data_dir=str(args.folder))
    torch.manual_seed(args.seed)
    env = Sessions(args.net_reward, site_reward=args.site_reward)
    model = Policy(args.available).cuda()
    run = clean_pufferl.create(pufferlib.namespace(**config), env, model)
    try:
        while run.global_step < args.steps:
            clean_pufferl.evaluate(run)
            clean_pufferl.train(run)
            if run.epoch % 4 == 0 or run.global_step >= args.steps:
                path = args.folder / f'actor-{run.global_step}.json'
                layers = [{k: v.detach().cpu().numpy().round(6).tolist() for k, v in layer.state_dict().items()}
                          for layer in model.actor if isinstance(layer, nn.Linear)]
                path.write_text(json.dumps(layers, separators=(',', ':')))
                stats = dict(steps=int(run.global_step), episodes=env.episodes, delivered=env.delivered,
                             web_assisted=env.assisted, seed=args.seed, net_reward=args.net_reward, site_reward=args.site_reward, available=args.available, gpu=torch.cuda.get_device_name())
                (args.folder / 'training.json').write_text(json.dumps(stats, indent=2))
                print(stats, flush=True)
    finally:
        clean_pufferl.close(run)


if __name__ == '__main__':
    main()
