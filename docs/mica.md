# How Mica works

Mica is the reference for a creature with its own controls, attachment physics, perception, and behavior.

The [unified Mica training experiment](../tools/animal/README.md) covers native PufferLib pretraining, desktop fine-tuning and paired replay. The desktop release still uses the controllers below.

| Part | Source |
| --- | --- |
| Pounce, wall and ceiling grip, silk dragline | [spider.js](../dist/spider.js) |
| Weight-programmed perception, roaming and pounce decisions | [spider-brain.js](../dist/spider-brain.js) |
| IK leg animation and oriented sprite placement | [mica-rig.js](../dist/mica-rig.js) |
| Webs, travel lines, storage and hunting state | [silk-web.js](../dist/silk-web.js), [fly.js](../dist/fly.js) |
| Learned net construction and hunting | [persistent-hunt.js](../dist/persistent-hunt.js), [quiet-web.js](../dist/quiet-web.js) |
| Desktop inputs, geometry updates and planner coordination | [desktop_simulation.js](../tools/desktop_simulation.js) |

## Watch a home grow

In an open bay, Mica first connects four real anchors. When two diagonals meet near the middle, she adds two spokes at their junction and winds inward for three turns. Other frames use the learned strand selector. Both approaches use the moving silk itself for footholds. In a corner, successive braces share knots along the expanding rim.

With roaming enabled and no fly present, she can pause on a knot and keep weaving. She can also tend a nearby home during later visits. Unfed growth stops after three passes. Deliveries can prompt earlier work and let corner webs grow further.

Run `node --test tools/gap-web.test.mjs` to check the spiral, interruption recovery and wall and shelf layouts.

## Tune an existing behavior

Open **Mica’s behavior** in the Mica Windows build, or use the controller sliders in [the playground](http://127.0.0.1:4372/play?character=spider&scene=fly-loft). Change one weight at a time. Compare against the defaults in the same scene and try both a stationary fly and one that crosses an open span. **Apply to desktop** saves the current browser weights for the matching local app data directory.

The six public settings control sighting memory and speed, pounce drive, roaming drive, prey attention, and motion lead. They edit connections in the controller. Learned policies also handle parts of web construction and navigation. Collision handling, silk constraints, and step timing come from the simulation.

## Evaluate a movement or hunting change

```sh
node --test tools/spider.test.mjs tools/spider-corners.test.mjs tools/spider-coins.test.mjs
node --test tools/fly-hunt.test.mjs tools/procedural-hunt.test.mjs tools/silk-web.test.mjs tools/persistent-hunt.test.mjs
```

The procedural generator in [`tools/procedural_hunt.mjs`](../tools/procedural_hunt.mjs) varies geometry, dimensions and perch/prey starts. Keep seeds fixed for comparisons. For web-learning changes, compare fly pickups and reusable paths with the same layout and fly spawns, plus time spent building and idle. Include open desktop-sized gaps, wall and ceiling transfers, silk junctions, and moving or disappearing anchors.

## Training experiments

The repository includes the shipped inference weights, evaluation code and training scripts. [`train_spider_puffer.py`](../tools/train_spider_puffer.py) trains the spider actor. [`train_persistent.py`](../tools/train_persistent.py) experiments with persistent nets and prey capture. The scripts use a separate Python environment with PyTorch, Gymnasium, PufferLib and its `clean_pufferl` trainer. They call Node for simulation work. The original experiment corpora and training environments are local research inputs. The source contribution workflow starts with the seeded tests above.

To change the atlas, edit [the source pose strip](../tools/art/mica-source.png), install SciPy in addition to the inference dependencies, then run `python tools/build_mica_atlas.py` and `python tools/build_mica_rig.py`. Check contact poses, all surface orientations, and bright and dark backgrounds. Keep the source strip and the generated textures together in an art change.

### Empty space and site selection

The travel planner surveys the current monitor for open rectangles between panels and text. The grid in [open-space.js](../dist/open-space.js) supplies up to six additional areas. Exact collision edges determine the final anchors and block spans in either direction. A long bridge offers two branch points near its thirds. A shorter one offers its middle. During a stalled approach below a panel, Mica can crawl around a clear lip to reach the upper surface. The planner favors a branch from existing silk and looks elsewhere after eight strands in a cluster or two failed approaches.

Run these commands from the project root to compare five synthetic layouts or inspect a time-lapse of the first seed.

```sh
node tools/eval_sites.mjs
node tools/replay_sites.mjs replay.html
```

The site metric counts distinct cells on a 4 by 3 grid containing a completed travel strand midpoint. The finer coverage metric counts cells on an 8 by 5 grid containing travel beads. Both measure the final frame. The replay colors strands tied to silk at both ends pink. The benchmark reports those as `double` and counts separated branch endpoints as `loose`. Pass a starting seed after the JSON output path to compare another three seeds. Blocked beads and text intersections are sampled at the end, so temporary contacts can go unreported. These scenes exercise the planner with known geometry. They do not measure screenshot detector accuracy.

For the PufferLib trainer, add `--site-reward --net-reward --available` to include randomized reading and chat layouts. The site bonus counts the first bridge and first branch in each zone at construction time. Use a separate output folder per training run. Evaluate exported actors with `node tools/persistent_session.mjs <actor.json> 183039 12 180 results.json --pages --desktop --available`. Use the same seeds and the same availability mask as the policy under evaluation. Check action counts as well as site counts and deliveries. A policy can appear competitive by always picking expansion.

## Screenshot and web benchmark, 2026-12-16

A stalled first approach now times out after nine seconds without meaningful progress. Getting closer or advancing through the silk route extends the deadline. Mica temporarily avoids the failed anchor for 35 seconds and favors a shorter trip from her current face until she finishes a bridge or that interval ends. A diagonal near a text tip also reserves clearance for both sideways motion and sag.

The [layout benchmark](geometry.md#replaying-detector-changes) used 25 static screens and 84 motion frames. The source desktop detector with the optional Windows kernels averaged 72.02 ms before and 62.87 ms after in the final paired BMP pass. Earlier speed-only runs had identical label digests on all 109 frames. The text refinement subsequently changed 18 frames. On 36 generated screenshots with Segoe UI and Arial, phantom solid boxes over text fell from 162 to 54. Both versions detected 385 of 432 row tops and all 108 controls. These are targeted collision checks, not an overall recognition score.

Two replays of the same 25 static screens used seed 2711 for 120 seconds and seed 676341 for 160 seconds. The table sums final-frame counts over all 50 sessions. Expired approaches count throughout each session.

| Measure | Previous | Updated |
| --- | ---: | ---: |
| Sessions with travel silk | 48 | 50 |
| Completed strands | 636 | 668 |
| Occupied sites | 226 | 244 |
| Covered cells | 812 | 859 |
| Branches | 203 | 197 |
| Expired approaches | 50 | 71 |
| Blocked strands, text crossings or loose knots | 0 | 0 |

The changes improved reach across the screen. More early retries and slightly fewer branches are tradeoffs. The next test should distinguish avoidable failed approaches from genuinely inaccessible surfaces and track branch survival under window movement.

### Orb webs in undisturbed spaces

After at least 70 seconds of local stillness, Mica can consider four knots on two existing travel strands on the same monitor. An opening must fit her body, avoid panels and text, and leave the hub clear of other strands. Larger openings need longer quiet periods. The planner reserves the second site for a larger web during the first five minutes of local stillness and keeps at most two orb frames at once.

The [design policy](../dist/orb-web.js) scores several placements and three densities with a [trained network](../dist/orb-weights.js). Recent fly sightings, distance to the first anchor, taper and local quiet time influence the choice. The network predicts the utility of a proposed layout. Construction rules determine the actual silk path. Mica attaches two crossbars to the travel strands, walks the frame, lays a diameter and radial spokes, then winds one continuous outward spiral. The spiral shares moving knots with the spokes. A local disturbance pauses weaving. Completed work can survive a pause, but losing a supporting line, obstructing the pocket or cutting a radial removes the dependent mesh. Individual spiral sections can be cut separately.

Run these from the project root. Training rewrites the orb weights. The two replay examples use ordinary roaming without flies and show the simulated sprite against simplified layouts.

```powershell
node tools/orb_courses.mjs train
.venv/Scripts/python.exe tools/train_weave.py orb
node tools/orb_courses.mjs test
node --test tools/orb-web.test.mjs
node tools/eval_orbs.mjs blank 17 2 420
node tools/replay_orbs.mjs releases/Mica-Orb-Replay.html
```

Synthetic training used 14,400 proposed designs. Validation compared 180 groups of twelve alternatives with independent geometry and flight sweeps. The target estimates extra interception area after excluding frame hits, discounted for weaving time. Mean utility was 2.788 for the network, 2.752 for the largest default-density opening, and 1.761 for a uniform choice. This score does not estimate actual fly deliveries.

In ten seven-minute quiet simulations (two seeds on each of the five layouts), seven sessions completed at least one orb, ten total. Neither dashboard run produced one. The largest measured span between spoke tips was 314 of 960 world units. Six separate seven-minute desktop-policy sessions with prey and detours, starting at seed 33041, ended with seven complete orbs. One fly snagged directly on orb material. More sessions are needed to compare hunting performance.

### Training for dense screens

The [scaffold planner](../dist/scaffold.js) considers two pairs of physical anchors in a clear slot. They can face each other across an opening, or two separate text rows can lead to a side wall. A learned score ranks the order of the four approaches. A solid divider connecting a header to the bottom can partition the desktop. The planner rejects destinations across such a divider. It ignores duplicate parallel supports but permits structural crossings. Mica must physically fasten both bridges before the orb planner can use them. The compact policy can also use existing travel lines and considers shorter sections while retaining body clearance, local stillness, and screen boundary checks.

Training uses [bounded docking trials](../tools/scaffold_courses.mjs) in the desktop collision engine. Each attempt gets up to 390 ticks per pin, with partial credit for reaching early pins and a time discount on completion. It is a proxy for the full controller. The 726 input layouts included 126 maps extracted from local screenshots and 600 generated scenes across ten families. Of these, 681 supplied candidates, including 125 screenshot maps. The final training set contained 26,996 attempts, including 11,152 from layouts with at least 40 elements. A separate compact orb ranker used 18,000 synthetic designs. Both are supervised models. The PufferLib motor actor and screenshot detector weights are unchanged.

Run from the project root with Node and the project inference environment. The source corpus stays local. Export scripts store geometry without pixels. Training replaces the corresponding JS weight files.

```powershell
.venv/Scripts/python.exe tools/dense_screens.py ../learned-desktop-geometry/corpus
.venv/Scripts/python.exe tools/dense_screens.py ../learned-desktop-geometry/corpus --challenge
node tools/scaffold_courses.mjs train
.venv/Scripts/python.exe tools/train_weave.py scaffold
node tools/scaffold_courses.mjs test
node tools/orb_courses.mjs train 1500 --compact
.venv/Scripts/python.exe tools/train_weave.py compactOrb
node tools/orb_courses.mjs test 300 --compact
node tools/dense_eval.mjs runs/dense-web/test.json runs/dense-web/check.json 240 39173 5
node tools/dense_eval.mjs runs/dense-web/challenge.json runs/dense-web/check-challenge.json 240 668543 4 --screens-only
node tools/replay_orbs.mjs releases/Mica-Dense-Replay.html --dense
```

Compare matched outputs with `node tools/dense_summary.mjs before.json after.json`. Success means at least one complete orb present at the end of a quiet simulation without prey. The two mixed runs share 20 screenshot layouts and five reference maps, with different generated scenes and seeds. The first run informed development. The final challenge used the 12 most populated maps from a separate 37-screenshot sample processed with the dense detector. They contained 57 to 118 detected elements. These are benchmark scenes, not measurements of a particular user's typical desktop.

| Runs with a complete orb | Previous | Dense build |
| --- | ---: | ---: |
| Mixed, 240 seconds | 15/45 | 33/45 |
| Mixed, 300 seconds | 12/45 | 30/45 |
| At least 40 elements, both mixed runs | 3/30 | 9/30 |
| Additional dense screenshot maps, 240 seconds | 2/12 | 10/12 |

The updated runs showed no sampled orb collisions at five-second checks. The second mixed run lost one previous success. Tight editor panes and tables with full rows are still difficult. These results combine new candidate generation, navigation filters, and learned ranking. They do not isolate the effect of training. The separate four-anchor test reached all four pins in 132 of 568 selections versus 119 for nearest first.
