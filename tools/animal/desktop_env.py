"""Slower reference backend. Same actor interface as the Mica native world."""
import os
import shutil
import subprocess

import gymnasium as gym
import numpy as np
import pufferlib


class DesktopEnv(pufferlib.PufferEnv):
    names = ("sites", "picked", "delivered", "assisted")

    def __init__(self, count, workers):
        if workers < 1 or count < 1 or count % workers:
            raise ValueError("use an equal number of lanes per Node worker")
        self.num_agents = count
        self.each = count // workers
        self.processes = []
        self.node = os.environ.get("NODE") or shutil.which("node") or shutil.which("node.exe")
        if not self.node:
            raise RuntimeError("Set NODE to the Node executable for desktop training")
        self.single_observation_space = gym.spaces.Box(-1, 1, (32,), np.float32)
        self.single_action_space = gym.spaces.Discrete(16)
        super().__init__()
        self.events = np.zeros((count, 4), np.float32)

    def _receive(self):
        for i, proc in enumerate(self.processes):
            raw = proc.stdout.read(self.each*38*4)
            if len(raw) != self.each*38*4:
                raise RuntimeError("short desktop worker response")
            batch = np.frombuffer(raw, np.float32).reshape(self.each, 38)
            rows = slice(i*self.each,(i+1)*self.each)
            self.observations[rows] = batch[:, :32]
            self.rewards[rows] = batch[:, 32]
            self.terminals[rows] = batch[:, 33]
            self.events[rows] += batch[:, 34:]

    def reset(self, seed=None):
        self.close()
        self.events.fill(0)
        for offset in range(0, self.num_agents, self.each):
            self.processes.append(subprocess.Popen([
                self.node, "tools/animal/worker.mjs",
                str(self.each), str(seed or 0), str(offset)],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE))
        self._receive()
        return self.observations, []

    def step(self, actions):
        a = np.asarray(actions)
        if a.shape != (self.num_agents,) or a.dtype.kind not in "iu" or a.min()<0 or a.max()>=16:
            raise ValueError("invalid Mica actions")
        if not self.processes:
            raise RuntimeError("reset desktop before stepping")
        for proc, group in zip(self.processes, a.astype(np.uint8).reshape(-1,self.each)):
            proc.stdin.write(group.tobytes())
            proc.stdin.flush()
        self._receive()
        return self.observations, self.rewards, self.terminals, self.truncations, []

    def close(self):
        for proc in self.processes:
            proc.stdin.close()
            proc.wait(timeout=30)
            proc.stdout.close()
        self.processes.clear()
