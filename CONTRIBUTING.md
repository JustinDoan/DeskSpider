# Contributing to Desk Hopper

Start with [Mica in the playground](README.md#run-from-source). The browser and Windows overlay share the simulation, so a change to physics, navigation, or animation should be checked in the playground first.

## Before opening a pull request

1. For a bug, record the scene, character, control mode, and steps to reproduce it. A small synthetic layout or a seed and a few coordinates is ideal.
2. Run `npm test`. Add or update a test for behavior changes. The default suite uses included fixtures and needs only Node.js.
3. For desktop changes, run `npm run build:desktop` on Windows. Check that the sprite stays click-through, the tray controls work, and any affected behavior works across monitor boundaries.
4. Describe what changed, how you tested it, and which limitations remain. Include provenance and redistribution terms for new art, fixtures, data, and weights.

Build output, local screenshots, personal settings, and experimental training runs belong outside pull requests. Use the [geometry guide](docs/geometry.md) to reconstruct a private layout as rectangles, walls, and floors. Review captured pixels and labels for personal details before sharing them.

## Where to start

- **Character or animation** — [Add a creature](docs/characters.md). Rivet is a small example of a custom movement mechanic. Mica is the full example of a controller, rig and environment working together.
- **Behavior regression** — Add a course under `tools/` or a geometry-only fixture under `tools/fixtures/`. Use fixed seeds and assert what the spider can do in the scene.
- **Detector** — [Label the smallest reproducible layout](docs/geometry.md) and compare profiles. For a model change include per-profile accuracy and latency on whole app families it did not train on.
- **Docs and setup** — Use commands that work on a fresh checkout. Note optional dependencies at the step that needs them.
