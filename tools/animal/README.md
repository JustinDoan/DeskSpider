# Training one Mica actor

Run from the repository root under Linux or WSL. This uses the project's PufferLib 2 checkout (9e1c5c3), Gymnasium, NumPy, PyTorch, GCC with OpenMP and Node 22+. The tested WSL setup uses PyTorch 2.4.1+cu121 and an RTX 4070 Ti SUPER. Use fresh run names. The example paths below match this workstation.

```bash
source ~/desk-mica-rl/env/bin/activate
export PYTHONPATH=~/desk-mica-rl/lib
export OMP_WAIT_POLICY=PASSIVE
export NODE=node.exe  # use node on Linux
python tools/animal/test_animal.py
python tools/animal/train.py --updates 384 --output runs/pretrain
python tools/animal/train.py --desktop --initial runs/pretrain/checkpoint.pt --output runs/finetune
"$NODE" tools/animal/evaluate.mjs runs/pretrain 1800917
"$NODE" tools/animal/evaluate.mjs runs/finetune 1800917
```

Each run writes a training report, a PyTorch checkpoint and an inference-only JSON actor. Initialization loads model weights and starts a new optimizer. Use the original hidden width when loading. Desktop defaults train 24 lanes on four workers for one two-minute episode each. For longer fine-tuning use multiples of 15 updates at the default 64-step horizon. The worker uses early prey releases, construction credit and net rewards. Evaluation uses normal release timing. All outputs stay under ignored runs folders.

## What a decision means

One lane selects one of 16 actions every 18 physics ticks (125 ms). The actor and critic share a 64-unit tanh layer. A custom synchronous PPO loop consumes PufferEnv buffers directly. It batches 16,384 lanes for 32 decisions, computes bootstrapped per-lane GAE and runs two shuffled update epochs. The training rate counts each new transition once and includes host transfers, sampling, simulation, returns and optimization. It excludes setup, reporting, checkpoint I/O and evaluation. The steady rate also excludes the first three updates on long runs. Rollout rate excludes optimization and GAE.

The first 16 inputs follow [observeRecovery](../../dist/spider-recovery.js) with a lead-adjusted target. The rest encode prey visibility and velocity, trapping, carrying, returning, home, silk coverage, position, dimensions, local silk, obstacles, absence of prey and elapsed time. Actions 0 through 11 use [huntMotor](../../dist/hunt-motor.js) semantics for pursuit, climbing, descent, jumps and timed strikes. The last four request perch, expand, approach and move toward center. Relative motion has a center target in the absence of prey or a return goal.

- [mica.c](mica.c) integrates four substeps, screen edges and up to one ledge. Four start families vary open space, delayed prey, prebuilt silk and close prey. Silk uses up to 16 line segments. An attached spider casts toward projected prey traffic or the screen center, stopping at the first shelf or screen boundary. Duplicate lines and rapid recasts are rejected. The 8 by 4 grid tracks coverage for observations and rewards. A snag requires the fly path to intersect a segment, and the earliest crossing wins. Anchors and the time between casts are approximations. The home is always available. Catch radius, bounce flight, contact probes, attachment and delivery are approximations. Rewards include progress, exploration, new silk, snags, pickups and deliveries.
- [desktop.mjs](desktop.mjs) maps the same actor onto [persistent sessions](../persistent_session.mjs). The reference path runs desktop physics, flight, web constraints and the existing handling of wrapping, weaving, riding and fastening. It can override ordinary movement and the hunt planner. A pending return uses the previous tick's goal. Strategy reads the motor choice every six seconds when eligible. Desktop fine-tuning and the remember replay variant latch a build request until the next strategy read. Sampled and greedy replay also test the instantaneous mode without this memory. Decisions during mandatory choreography can have no motor effect.
- [evaluate.mjs](evaluate.mjs) runs four shards of six paired layouts by default. It compares the shipped foraging policy and motors with sampled, greedy and build-memory variants. Each session lasts 120 seconds. These are procedural desktop scenes without optional detours. The number of flies issued depends on earlier catches. Compare issued, delivered, assisted and distinct construction sites together. A site is a zone containing a completed bridge, counted once per episode.

This covers autonomous foraging. Individual strand design, home placement, procedural choreography, cursor interaction, coins, live window changes and personality controls still need separate work before a single actor could replace the desktop stack. No release weights are loaded from these folders.

## Another animal

Add a species entry with ordered event names in [env.py](env.py) and a same-named C file implementing the batch ABI in [mica.c](mica.c). Export lane_size, inputs, outputs and batch. Each lane owns its RNG and resets itself on terminal while preserving that transition's reward. Inputs must be bounded float32 vectors, actions scalar int32 indices and terminals single bytes. Event counters accumulate per lane until explicit reset. The generic learner reads both space sizes from the environment. Add a species-specific reference adapter and tests before evaluating transfer. Only Mica has an implementation today.

## First benchmark on 2026-12-16

The corrected native run mica-unified-01 used seed 48913 and 384 updates. It processed 201,326,592 decisions in 42.08 timed seconds, averaging 4.78 million decisions/s. The steady rollout rate was 13.11 million/s. On 1,024 held-out native episodes, sampled play delivered 14.59 prey per episode, greedy play 13.42 and uniform random 6.74. The separate mica-unified-desktop-01 fine-tune processed 23,040 decisions at 1,798/s. This short run checks transfer and does not establish convergence.

Paired JavaScript replay with starting seed 1800917, 24 two-minute sessions per row, yielded the following totals.

| Policy | Issued | Picked | Delivered | Via silk | Sites |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shipped | 31 | 19 | 13 | 12 | 76 |
| Native sampled | 37 | 30 | 20 | 5 | 37 |
| Native greedy | 34 | 25 | 16 | 4 | 27 |
| Native sampled with build memory | 34 | 24 | 16 | 6 | 64 |
| Fine-tuned sampled | 35 | 22 | 15 | 4 | 27 |
| Fine-tuned greedy | 32 | 24 | 17 | 9 | 33 |
| Fine-tuned sampled with build memory | 32 | 23 | 17 | 6 | 50 |

This first benchmark used cell-based snags. The segment model supersedes it for training. Re-evaluate both exported actors on the same desktop session seeds to compare behavior, since the two native reward scales and catch conditions differ.

## Segment experiment, 2026-12-16

The mica-span-02 run processed 201,326,592 transitions at 3.54 million training decisions/s, including PPO updates, while desktop replays were also running. Sampled play delivered 13.68 prey per native episode, 8.80 via silk. Uniform random play delivered 5.97 and 3.25 respectively.

On 24 new paired desktop sessions starting at seed 620903, the updated planner with the existing desktop controller delivered 20 flies, 15 via silk, across 85 sites. The new sampled actor delivered 30, 9 via silk, across 50 sites. Retaining build requests between strategy decisions brought the actor to 80 sites and 11 assisted deliveries, with 20 deliveries overall. For comparison, the earlier cell-trained sampled actor with the old planner had 27 deliveries, 8 assisted, across 29 sites. Both planner and training environment changed in that comparison. Keep the existing desktop actor for now. The next model should separate web strategy from movement and select actual anchor pairs instead of projecting a single cast.
