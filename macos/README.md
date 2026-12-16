# Mica for macOS

## Install Mica

Mica requires macOS 14 or later and supports Apple silicon and Intel Macs.

1. [Download Mica for Mac](https://github.com/JustinDoan/DeskSpider/releases/latest/download/Mica-macOS-universal.zip).
2. Unzip the download and drag **Mica.app** into **Applications**.
3. Open **Mica**, then click the spider in your menu bar to open her Journal or change settings.

The app is ad hoc signed. If macOS blocks the first launch, try opening Mica once, then go to **System Settings → Privacy & Security** and choose **Open Anyway** for Mica. [Apple’s first-launch instructions](https://support.apple.com/en-us/102445)

## Build from source

Use a Mac running macOS 14 or later with Swift 6, Python 3 and esbuild on PATH. From the repository root run

```sh
python3 macos/build.py
open Mica.app
```

You can set `ESBUILD` to an absolute path. The build uses the local architecture and an ad hoc signature. Rebuilding may require renewing permissions. To package a universal build, run the following from the repository root.

```sh
python3 macos/build.py --universal
ditto -c -k --keepParent Mica.app Mica-macOS-universal.zip
```

Open `Mica.app` and click the spider in the menu bar. Mica occupies the primary screen. The overlay normally passes clicks through to your apps.

## Living World

| First 26 knots | Completed 217-knot home |
| --- | --- |
| ![Silk tube and initial supports](docs/foundation.png) | ![Completed retreat with three food pockets and side hammock](docs/sanctuary.png) |

Enlarged previews use the Mac silk renderer with sample data on a plain background.


- Up to three insects can roam together. Mica weighs distance, visibility, hunger and difficulty before committing to a jump. Gnats drift toward the pointer, crickets hop and moths seek bright patches when Local Screen Analysis is enabled. One extra treat can wait in the Journal.
- After 181 knots, Mica adds a side hammock and laces it into the surrounding silk, reaching 217 knots. A cut relaxes nearby threads. Mica eats stored prey when hungry and crawls through a silk opening to rest.
- Her Journal shows the active insects and the changing shape of the silk. Mica remembers broad hunting areas and sometimes stops to watch motion or groom her front legs.
- Mica follows the primary display. She remembers a corner and pin setting for each display, carrying the same nest progress and pantry between them. She can follow moving and resizing window edges when the path is clear. Dragging and scrolling can catch her attention without reading the dragged content.

## Living with Mica

- Open **Mica’s Journal** for observations, milestones, appearances, and treats. Try a gnat, moth, or cricket. Mica can also catch flies on her own.
- Slowly stroke the cursor back and forth over her while she is free. No clicking is required. Fast movement might startle her, but earned trust stays intact.
- **Relocate Home** pins a corner. **Choose Automatically** lets her move away from a consistently busy area. The hammock grows one strand at a time. She repairs key supports first.
- Hold **Control + Option** while dragging across silk, or choose **Cut Silk** and press **Escape** to finish. The scissors menu icon indicates that the overlay is capturing mouse input. The shortcut may conflict with other apps that use the same modifiers.
- **Clear Travel Silk** keeps the home. **Reset Home** asks before removing the nest, food and construction progress. Choose **Build a Home** to start again.
- **Quiet Companion** keeps Mica near home. **Follow macOS Focus** is optional. A manual override lasts until the next observed change. The system may withhold Focus status, especially for a locally signed build. If the menu reports that it is waiting, manual control still works. Shortcuts can also open `deskspidermica://focus-on` or `deskspidermica://focus-off` on Focus transitions when automatic mode is enabled.

## Desktop Awareness

Window tracking works by default. The two extra sensors start off. Enable each separately in **Desktop Awareness**. macOS may require approval in System Settings → Privacy & Security and a relaunch.

- **Icon Positions via Accessibility** requests geometry from Dock and Finder. Available elements depend on macOS. The system may not expose some icons.
- **Local Screen Analysis** uses Screen Recording permission to sample a reduced image of the primary display, excluding Mica. It extracts persistent edges and looks for small isolated motion. It cannot identify every object or reliably separate content from decoration. Images are processed in memory and never written to disk or uploaded. Analysis suspends during Quiet Companion, pause, and extended inactivity.
- **Show Climbable Edges** lets you inspect the current map. Hidden windows, custom controls, and auto-hidden Docks may produce inaccurate ledges.

## Local state and verification

Home knots, food, damage, trust, energy and Journal progress live in `~/Library/Application Support/DeskSpider-Mica/habitat.json` with a previous copy alongside it. Temporary strands and screen geometry are omitted. Menu preferences use macOS defaults.

Run `Mica.app/Contents/MacOS/Mica --check` for an isolated session that exercises window changes, movement, hunting, home recovery and the Journal. This session does not write the normal save or request screen access. Run `node --test tools/mac-silk.test.mjs` for the silk regression checks.
