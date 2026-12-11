# Label screenshot geometry

Start the dev server with `npm start` and open the [labeler](http://127.0.0.1:4372). Paste a screenshot with **Ctrl+V**, drop an image, or use **Try a sample**.

- **F** draws a floor that catches a landing from above. **W** draws a wall that blocks from both sides.
- **B** draws a box. **Solid** fills the rectangle. **Enterable** leaves its interior free and allows you to mark the sides that should block traversal.
- **V** selects labels, **Delete** removes them and **Ctrl+Z** undoes changes. Select the label in the sidebar if it overlaps another one.
- Use **Play test** to check the geometry. Mark an intentional empty example reviewed with zero labels.

Labels use image pixel coordinates with origin at the top left. Floors have equal Y endpoints and walls have equal X endpoints. Solid boxes can carry an orthogonal outline in thousandths of the box width and height. The stepped workspace in `runs/stepped-geometry/` is a generated scene with a small replay fixture.

The dev server saves imports and annotations under `dataset/`, or under the directory pointed to by `LDG_DATA_DIR`. Use `py -3.12 tools/make_labeling_examples.py` with Pillow installed and the labeler running to queue the synthetic starter scenes. Group whole app families when designing train and evaluation splits so that similar screens do not appear on both sides.

For a bug report, record the detector profile and screenshot size. If a screenshot is private, recreate the problem with the smallest scene that preserves the relevant geometry. Share synthetic screenshots, dimensions, and labels with the report.
