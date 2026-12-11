# Add a creature

[Rivet the spring hare](../dist/spring.js) is the shortest example of custom art plus movement. [Mica](mica.md) shows how to go further with perception, a rig, and interactions with the environment.

## Start with a palette and a body

Create `dist/moth.js`. Give the creature a stable ID matching the filename. The shared runner uses a 960-pixel reference width. Body dimensions and velocity are in simulation units. The renderer expects a 48×48 buffer of palette indices, with index 0 transparent.

```js
import {pixelCanvas} from './pixels.js';

export const moth = {
  id: 'moth',
  name: 'Ash',
  label: 'Ash the moth',
  tip: 'Ash prefers short hops between nearby perches.',
  bodyWidth: 16,
  bodyHeight: 13,
  speed: 110,
  jump: 330,
  palette: [0, 0x302d38, 0xb5a391, 0xf3dec5],
  create() {
    const canvas = pixelCanvas();
    return {
      frame(world, body, now) {
        canvas.clear();
        const wings = Math.abs(body.vx) > 8 || !body.grounded
          ? 2 + Math.floor(now / 110) % 3
          : 2;
        canvas.rect(15, 33 - wings, 18, wings, 2);
        canvas.rect(21, 29, 6, 5, 1);
        canvas.dot(body.facing < 0 ? 21 : 26, 29, 3);
        return canvas.pixels;
      }
    };
  }
};
```

1. Import `moth` from `./moth.js` and add it to `creatures` in [`dist/creatures.js`](../dist/creatures.js). The playground, desktop launcher, and generated Windows tray roster read this registry. For extra browser modules beyond the creature file and existing shared modules, add their paths to the [server asset list](../server.mjs).
2. Run `npm start` and open [Ash in the playground](http://127.0.0.1:4372/play?character=moth). Try Roam, Manual, and a coin on another platform.
3. Run `npm run build:desktop` on Windows. Select Ash in the tray or use **Run on desktop**. The Mica-only package is dedicated to her. Use the developer overlay or full package to test the expanded roster.

## Add movement in small steps

The runner calls optional hooks on the creature spec in [`dist/runner.js`](../dist/runner.js).

| Hook | Example |
| --- | --- |
| `beforeStep` | Charge a spring while grounded, or transform the current controls. |
| `jumpScale` | Adjust vertical takeoff speed and consume the stored charge. |
| `onTakeoff`, `beforeMove`, `afterMove`, `onContact` | Change motion or grip with access to the shared collision step. |
| `directRoute` | Propose a path by replaying controls, as the glider does. |

Keep movement state on the body so a planner that copies it can replay the same actions. Keep render state inside the instance returned by `create()`. The Windows overlay caches art updates separately from sprite translation.

Add a focused test under `tools/`, using [Rivet’s test](../tools/spring.test.mjs) as a starting point. Cover a representative movement, an edge case such as a corner or wall contact, and valid palette indices in the animation frame. Test with `npm test`.
