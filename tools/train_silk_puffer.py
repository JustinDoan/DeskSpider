"""Train a high-level board/continue decision with PufferLib 2 clean_pufferl.
Generate train.json and validation.json with silk_courses.mjs before running.
Each one-step episode replays the measured outcome of the selected motor action.
"""
import argparse
import ast
import configparser
import json
from pathlib import Path

import clean_pufferl
import gymnasium
import numpy as np
import pufferlib
import torch
from torch import nn
from torch.distributions import Categorical


def dataset(path):
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    if 'cases' in data:
        return (np.array([c['obs'] for c in data['cases']], np.float32),
                np.array([c['outcomes'] for c in data['cases']], np.float32))
    observations = np.array([r['obs'] for r in data['rows']], np.float32)
    ticks = np.array([r['cost'] for r in data['rows']], np.float32)
    rewards = np.where(ticks > data['horizon'], -1., 2. - ticks / data['horizon'])
    if data.get('junction_bonus'):
        # Prefer successful connected routes when they are competitive in time.
        transfers = np.array([r['transfer'] for r in data['rows']], np.float32)
        rewards[:, 1] += data['junction_bonus'] * transfers * (ticks[:, 1] <= data['horizon'])
    return observations, rewards


class SilkCourt(pufferlib.PufferEnv):
    def __init__(self, data, count, seed):
        self.states, self.outcomes = data
        self.num_agents = count
        self.design = self.states.ndim == 3
        self.node = np.zeros(count, np.int32)
        self.single_observation_space = gymnasium.spaces.Box(-1, 1, (self.states.shape[-1],), np.float32)
        self.single_action_space = gymnasium.spaces.Discrete(2)
        self.rng = np.random.default_rng(seed)
        super().__init__()

    def close(self):
        pass  # All observations and outcomes are in memory.

    def draw(self):
        self.rows = self.rng.integers(len(self.states), size=self.num_agents)
        self.node.fill(0)
        self.observations[:] = self.states[self.rows, 0] if self.design else self.states[self.rows]

    def reset(self, seed=None):
        if seed is not None:
            self.rng = np.random.default_rng(seed)
        self.draw()
        return self.observations, []

    def step(self, actions):
        action = actions.reshape(-1)
        if self.design:
            self.node = self.node*2 + 1 + action
            done = self.node[0] >= self.states.shape[1]
            self.terminals[:] = done
            if done:
                self.rewards[:] = self.outcomes[self.rows, self.node-self.states.shape[1]]
                self.draw()
            else:
                self.rewards.fill(0)
                self.observations[:] = self.states[self.rows, self.node]
        else:
            self.rewards[:] = self.outcomes[self.rows, action]
            self.terminals[:] = True
            self.draw()
        return self.observations, self.rewards, self.terminals, self.truncations, []


class Policy(nn.Module):
    def __init__(self, inputs):
        super().__init__()
        self.actor = nn.Sequential(nn.Linear(inputs, 32), nn.Tanh(), nn.Linear(32, 2))
        self.critic = nn.Sequential(nn.Linear(inputs, 32), nn.Tanh(), nn.Linear(32, 1))

    def forward(self, obs, action=None):
        dist = Categorical(logits=self.actor(obs))
        act = dist.sample() if action is None else action.long().reshape(-1)
        return act, dist.log_prob(act), dist.entropy(), self.critic(obs)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--folder', type=Path, default=Path('runs/mica-silk'))
    parser.add_argument('--seed', type=int, default=14037)
    parser.add_argument('--steps', type=int, default=2097152)
    args = parser.parse_args()
    defaults = configparser.ConfigParser()
    defaults.read(Path(clean_pufferl.__file__).parent / 'config/default.ini')
    config = {}
    for key, value in defaults['train'].items():
        try:
            config[key] = ast.literal_eval(value)
        except (ValueError, SyntaxError):
            config[key] = value
    config.update(env='Mica silk', seed=args.seed, total_timesteps=args.steps,
                  batch_size=8192, minibatch_size=512, bptt_horizon=1, learning_rate=.002,
                  ent_coef=.014, gamma=0., update_epochs=4, exp_id='checkpoints',
                  data_dir=str(args.folder), checkpoint_interval=512)
    torch.manual_seed(args.seed)
    env = SilkCourt(dataset(args.folder / 'train.json'), 256, args.seed)
    valid, reward = dataset(args.folder / 'validation.json')
    if env.design:
        config.update(env='Mica web design', gamma=.99)
    model = Policy(env.states.shape[-1]).cuda()
    validation = torch.tensor(valid, device='cuda')
    run = clean_pufferl.create(pufferlib.namespace(**config), env, model)
    best = -np.inf
    try:
        while run.global_step < args.steps:
            clean_pufferl.evaluate(run)
            clean_pufferl.train(run)
            if run.epoch % 8 == 0 or run.global_step >= args.steps:
                with torch.no_grad():
                    choices = model.actor(validation).argmax(-1).cpu().numpy()
                indices = np.arange(len(choices))
                if env.design:
                    node = np.zeros(len(choices), np.int32)
                    for _ in range(3):
                        node = node*2 + 1 + choices[indices, node]
                    actions = node-choices.shape[1]
                else:
                    actions = choices
                score = float(reward[indices, actions].mean())
                if score > best:
                    best, selected = score, int(run.global_step)
                    layers = [{k: v.detach().cpu().numpy().round(6).tolist() for k, v in layer.state_dict().items()}
                              for layer in model.actor if isinstance(layer, nn.Linear)]
                    (args.folder/'actor.json').write_text(json.dumps(layers))
        report = dict(trainer='PufferLib clean_pufferl 9e1c5c3', gpu=torch.cuda.get_device_name(),
                      decisions=int(run.global_step), selected_step=selected, seed=args.seed,
                      train_states=len(env.states), validation_states=len(valid), validation_reward=best)
        (args.folder/'training.json').write_text(json.dumps(report, indent=2))
    finally:
        clean_pufferl.close(run)


if __name__ == '__main__':
    main()
