import unittest
from pathlib import Path
import subprocess
import tempfile
import numpy as np
import torch
from env import AnimalEnv
from train import advantages


class TestAnimal(unittest.TestCase):
    def test_silk(self):
        with tempfile.TemporaryDirectory() as tmp:
            binary=Path(tmp)/"silk"
            subprocess.run(["gcc","-std=c11","-Wall","-Wextra","-Werror","-fopenmp",
                            str(Path(__file__).with_name("test_silk.c")),"-lm","-o",str(binary)],check=True)
            subprocess.run([binary],check=True)

    def test_replay_and_autoreset(self):
        env = AnimalEnv(128, threads=2)
        start = env.reset(13)[0].copy()
        rng = np.random.default_rng(9)
        actions = rng.integers(16,size=(960,128),dtype=np.int32)
        for i,a in enumerate(actions):
            obs,r,d,t,_ = env.step(a)
            self.assertTrue(np.isfinite(r).all() and np.all(np.abs(obs)<=1))
            self.assertTrue((d==(i==959)).all() and not t.any())
        self.assertTrue(np.all(obs[:,31]==0))
        self.assertTrue((env.events.sum(axis=0)>0).all())
        self.assertTrue((env.events[:,4]<=env.events[:,3]).all())
        self.assertTrue((env.events[:,3]<=env.events[:,2]).all())
        end, events = obs.copy(), env.events.copy()
        env.threads = 1
        np.testing.assert_array_equal(env.reset(13)[0],start)
        self.assertFalse(env.events.any())
        for a in actions:
            env.step(a)
        np.testing.assert_array_equal(env.observations,end)
        np.testing.assert_array_equal(env.events,events)
        self.assertFalse(np.array_equal(start,env.reset(14)[0]))

    def test_invalid_and_vector_api(self):
        env = AnimalEnv(4)
        for a in [[1],[-1]*4,[16]*4,[2.5]*4,[2**32]*4]:
            with self.assertRaises(ValueError):
                env.step(a)
        env.async_reset(321)
        env.send(np.array([12,13,14,15]))
        obs,_,_,_,_,ids,mask=env.recv()
        self.assertEqual(obs.shape,(4,32))
        self.assertTrue(mask.all())
        self.assertEqual(len(ids),4)

    def test_gae_stops_at_done_and_bootstraps_each_lane(self):
        rewards=torch.tensor([[1.,2.],[3.,4.]])
        done=torch.tensor([[True,False],[False,True]])
        v=torch.tensor([[.1,.2],[.3,.4]])
        adv=advantages(rewards,done,v,torch.tensor([10.,20.]),1.,1.)
        torch.testing.assert_close(v+adv,torch.tensor([[1.,6.],[13.,4.]]))


if __name__=="__main__":
    unittest.main()
