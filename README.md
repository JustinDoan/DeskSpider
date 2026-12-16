# Desk Hopper

<img src="docs/mica.png" alt="Mica, a pixel-art jumping spider" width="128" align="right">

**Mica turns your desktop into a habitat.** She climbs window edges, jumps between ledges, hunts flies, and builds silk she can travel along. Desk Hopper turns visible desktop shapes into collision geometry and draws Mica in a click-through Windows overlay.

**Windows x64** · [Download Mica](https://github.com/JustinDoan/DeskSpider/releases/latest/download/Mica-Windows-x64.exe) · [All builds and checksums](https://github.com/JustinDoan/DeskSpider/releases/latest)

**macOS 14 or later** · [Download Mica for Mac](https://github.com/JustinDoan/DeskSpider/releases/latest/download/Mica-macOS-universal.zip) · [Install and use Mica](macos/README.md)

Mica now looks for quiet gaps between panels and text as she roams. She can build two supporting bridges and weave a compact orb when space is tight. This behavior is automatic and independent of the screenshot detector profile. [How the web planner works](docs/mica.md#training-for-dense-screens)

## Mica in motion

| Pouncing to a coin | Rappelling and climbing silk |
| :---: | :---: |
| <img src="docs/demos/pounce.gif" width="420" alt="Mica pounces from one ledge to another, picks up a coin, and leaves a silk line across the gap."> | <img src="docs/demos/silk-climb.gif" width="420" alt="Mica rappels to the floor, fastens the silk, and climbs back up. A close-up shows her feet gripping the line."> |
| **Weaving between panels** | **Catching and storing a fly** |
| <img src="docs/demos/web-building.gif" width="420" alt="Time-lapse of Mica laying interconnected silk strands between two panels."> | <img src="docs/demos/fly-hunt.gif" width="420" alt="A fly snags on silk. Mica pounces, wraps the fly, and fastens it to her home web."> |

The pounce was captured in the **Silk Span** playground. The other clips are close-ups or time-lapses from simulation replays.

## Try Mica

On Windows x64, open `Mica-Windows-x64.exe` from the project's release assets. It uses .NET Framework 4.8 or 4.8.1 and the Microsoft Edge WebView2 Runtime. Right-click Mica's spider icon in the notification area for her controls.

| Do this | Control |
| --- | --- |
| Watch a hunt | **Release a fly** or enable **Occasional wild flies** |
| Set up a home | **Build a prey-storage home**. Toggle **Experimental learned net foraging** to try the learned policy. |
| Cut silk | Drag across it while holding the left mouse button, or choose **Clear silk** |
| Set a target | Press **Ctrl+Alt+C** at the pointer to place a coin |
| Change her behavior | Choose **Roam**, **Follow cursor**, or **Pause**. Open **Mica’s behavior** to tune six controller weights. |
| See what she can climb | Open **Desktop map** and choose **Show collision map** |

The desktop scanner processes screenshots locally and does not upload them. Screenshots you import into the developer labeler are saved locally until you remove them.

## Run from source

The browser playground works with **Node.js 22+** and has no npm dependencies. Its designed scenes need neither Python nor a Windows overlay.

```sh
npm start
```

Open [Mica in Silk Span](http://127.0.0.1:4372/play?character=spider&scene=silk-span) or [Fly Loft](http://127.0.0.1:4372/play?character=spider&scene=fly-loft). Try releasing a fly, placing a coin, or enabling **Show colliders**. The character selector also contains the other example creatures.

For screenshot prediction, put Python 3.12 in a project-local virtual environment and install the pinned inference dependencies.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Restart the server, then try **Model prediction** on the generated **Wrapped text and stepped panel** example. You can use `LDG_PYTHON` to point the server at another Python executable.

For the Windows developer overlay, install the .NET 10 SDK and run `npm run build:desktop`, then click **Run on desktop** in the playground. See the [Windows build guide](packaging/README.md) to build the Mica-only distributable EXE.

## Contribute

- [Add a creature](docs/characters.md) with a palette, animation, and optional movement hooks.
- [Explore Mica’s controller and training](docs/mica.md) to work on movement, hunting, or silk.
- [Label or test screenshot geometry](docs/geometry.md) with the local labeler.
- [Run checks and submit changes](CONTRIBUTING.md) for code, art, models, and documentation.

The simulation and browser UI source live in `dist/`. Windows overlay code lives in `native/`, and inference, tests, and training tools live in `tools/`.

## License

[Apache License 2.0](LICENSE). See the [project notice](NOTICE) and [asset and model provenance](docs/provenance.md) for the origins of the proposed release inputs and the bundled dependency notices.
