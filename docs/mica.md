# How Mica works

Mica is the reference for a creature with its own controls, attachment physics, perception, and behavior.

| Part | Source |
| --- | --- |
| Pounce, wall and ceiling grip, silk dragline | [spider.js](../dist/spider.js) |
| Weight-programmed perception, roaming and pounce decisions | [spider-brain.js](../dist/spider-brain.js) |
| IK leg animation and oriented sprite placement | [mica-rig.js](../dist/mica-rig.js) |
| Webs, travel lines, storage and hunting state | [silk-web.js](../dist/silk-web.js), [fly.js](../dist/fly.js) |
| Learned net construction and hunting | [persistent-hunt.js](../dist/persistent-hunt.js), [quiet-web.js](../dist/quiet-web.js) |
| Desktop inputs, geometry updates and planner coordination | [desktop_simulation.js](../tools/desktop_simulation.js) |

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
