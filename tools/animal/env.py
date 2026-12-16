"""Batched native animal environments for the project's PufferLib 2 checkout."""
import ctypes as ct
from pathlib import Path
import subprocess
import tempfile

import gymnasium as gym
import numpy as np
import pufferlib

# Species own dynamics and event names. The trainer reads spaces from the ABI.
SPECIES = {"mica": ("built", "snagged", "picked", "delivered", "assisted", "explored")}


class AnimalEnv(pufferlib.PufferEnv):
    def __init__(self, count=8192, species="mica", threads=4, buf=None):
        if count < 1 or threads < 1:
            raise ValueError("positive lane and thread counts required")
        self.names = SPECIES[species]
        self.num_agents = count
        self.threads = threads
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / "animal.so"
            subprocess.run(["gcc", "-std=c11", "-O3", "-march=native", "-fopenmp",
                            "-fPIC", "-shared", str(Path(__file__).with_name(species+".c")),
                            "-lm", "-o", str(lib)], check=True)
            self.core = ct.CDLL(str(lib))
        self.core.lane_size.restype = ct.c_size_t
        self.core.batch.argtypes = [ct.c_void_p, ct.c_int] + [ct.c_void_p]*5 + [
            ct.c_uint32, ct.c_int, ct.c_int]
        self.core.batch.restype = None
        self.single_observation_space = gym.spaces.Box(-1, 1, (self.core.inputs(),), np.float32)
        self.single_action_space = gym.spaces.Discrete(self.core.outputs())
        super().__init__(buf)
        self.state = np.empty((count, self.core.lane_size()), np.uint8)
        self.events = np.zeros((count, len(self.names)), np.float32)
        for arr, shape, dtype in [
            (self.observations, (count, self.core.inputs()), np.float32),
            (self.rewards, (count,), np.float32), (self.terminals, (count,), np.bool_)]:
            if arr.shape != shape or arr.dtype != dtype or not arr.flags.c_contiguous or not arr.flags.writeable:
                raise ValueError("incompatible Puffer buffer")
        self.reset()

    def _run(self, actions, seed, reset):
        self.core.batch(self.state.ctypes.data, self.num_agents, actions.ctypes.data,
                        self.observations.ctypes.data, self.rewards.ctypes.data,
                        self.terminals.ctypes.data, self.events.ctypes.data,
                        seed, reset, self.threads)

    def reset(self, seed=None):
        self.events.fill(0)
        self.truncations.fill(False)
        self._run(self.actions, seed or 0, True)
        return self.observations, []

    def step(self, actions):
        a = np.asarray(actions)
        if a.shape != (self.num_agents,) or a.dtype.kind not in "iu" or (
                a.min() < 0 or a.max() >= self.single_action_space.n):
            raise ValueError("expected one valid discrete action per lane")
        self._run(np.ascontiguousarray(a, dtype=np.int32), 0, False)
        return self.observations, self.rewards, self.terminals, self.truncations, []

    def close(self):
        pass
