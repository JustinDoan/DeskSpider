# Label screenshot geometry

Start the dev server with `npm start` and open the [labeler](http://127.0.0.1:4372). Paste a screenshot with **Ctrl+V**, drop an image, or use **Try a sample**.

- **F** draws a floor that catches a landing from above. **W** draws a wall that blocks from both sides.
- **B** draws a box. **Solid** fills the rectangle. **Enterable** leaves its interior free and allows you to mark the sides that should block traversal.
- **V** selects labels, **Delete** removes them and **Ctrl+Z** undoes changes. Select the label in the sidebar if it overlaps another one.
- Use **Play test** to check the geometry. Mark an intentional empty example reviewed with zero labels.

Labels use image pixel coordinates with origin at the top left. Floors have equal Y endpoints and walls have equal X endpoints. Solid boxes can carry an orthogonal outline in thousandths of the box width and height. The stepped workspace in `runs/stepped-geometry/` is a generated scene with a small replay fixture.

The dev server saves imports and annotations under `dataset/`, or under the directory pointed to by `LDG_DATA_DIR`. Use `py -3.12 tools/make_labeling_examples.py` with Pillow installed and the labeler running to queue the synthetic starter scenes. Group whole app families when designing train and evaluation splits so that similar screens do not appear on both sides.

For a bug report, record the detector profile and screenshot size. If a screenshot is private, recreate the problem with the smallest scene that preserves the relevant geometry. Share synthetic screenshots, dimensions, and labels with the report.

## Replaying detector changes

The compact selector scores candidate boxes. Refinement can turn rows of glyphs into one-way ledges. A word or two-line box can survive suppression because it has low overlap with the full row. The refiner now removes that solid only when it matches a fragment of an aligned group with replacement floors. It preserves unmatched boxes and outlines.

The optional Windows library computes normalized RGB means and second moments with one running integral row. The NumPy path remains available on other platforms and with older libraries. Rebuild the DLL after editing the C source. Close any source detector using the DLL first.

```powershell
.venv/Scripts/python.exe packaging/native_features.py tools/geometry_features.dll
.venv/Scripts/python.exe -m unittest discover -s tools -p 'test_*.py'
.venv/Scripts/python.exe tools/bench_text_surfaces.py
.venv/Scripts/python.exe tools/bench_text_surfaces.py --font C:/Windows/Fonts/arial.ttf
.venv/Scripts/python.exe tools/bench_layout.py ../learned-desktop-geometry/corpus runs/layout.json --layouts runs/scenes.json
node tools/eval_screens.mjs runs/scenes.json runs/silk.json 2711 120
```

The text benchmark generates temporary screenshots at three sizes, two themes and three display scales. It checks row coverage, false floors, solid obstacles over text and button retention. The layout benchmark needs a local corpus with validation folders under public-final, vision-holdout, robust-synthetic or motion-v1. It times uncached BMP requests with appearance crops, retaining the engine's incremental feature caches between frames. Use the same files and order for comparisons. Frame digests ignore random IDs. Layout exports omit appearance pixels and are local research inputs.

The screen replay uses the desktop acceptance threshold of 0.86 after inference at 0.79. It measures autonomous construction on a stationary screen without prey. Inspect the final blocked, crossings and loose counts alongside coverage and construction totals. The separate [actor replay](../tools/animal/README.md) includes moving prey.
