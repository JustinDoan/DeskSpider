# Desk Hopper for Windows

The Windows x64 builds use .NET Framework 4.8 or 4.8.1 and run all five detector profiles locally.

| Download | EXE size | Extracted files | Runtime |
| --- | ---: | ---: | --- |
| `releases/Mica-Windows-x64.exe` | 17.97 MB | 68.23 MB | Uses the installed [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) |
| `releases/DeskHopper-Compact-Windows-x64.exe` | 18.46 MB | 68.85 MB | Uses the installed [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) |
| `releases/DeskHopper-Windows-x64.exe` | 38.1 MB | 151.5 MB | Includes Node.js |

Double-click the EXE. The first launch unpacks a versioned copy under `%LOCALAPPDATA%\Desk Hopper\versions`. Subsequent launches reuse it. The compact version executes the simulation in a hidden WebView2 instance and serves the playground through the bundled Python runtime. WebView2 maintains a separate local profile under `%LOCALAPPDATA%\Desk Hopper\WebView`. Use the Node build on systems without WebView2.

Mica opens directly as the jumping spider. Right-click her spider icon in the Windows notification area to release flies, build or clear webs, place coins, pause or change how she moves. Open **Mica’s behavior** to tune her six controller weights or restore defaults. Drag across silk while holding the left mouse button to cut it. Use **Desktop map** for collision outlines, refresh, and detector profiles. Mica shares her saved controller weights with Desk Hopper under `%LOCALAPPDATA%\Desk Hopper\data`.

The two Desk Hopper builds include all six characters and the browser playground. Right-click the Desk Hopper icon in the Windows notification area to change animals, place coins, show the collision map, open the playground, or quit. Choose Mica to unlock fly and silk controls. The playground saves imported screenshots and settings in the current user's `%LOCALAPPDATA%\Desk Hopper\data`.

## Rebuilding

Build on Windows x64 with Python 3.12, Node.js, Git, CMake, the .NET 10 SDK and Visual Studio 2022. Install its x64 C++ tools, VC143 redistributable files and .NET Framework 4.8 targeting pack. Run `py -3.12 packaging/build_windows.py` for Mica with dense-layout weaving enabled by default. The explicit `--mica` flag also works. Use `--compact` for the six-character WebView2 build or `--full` for the six-character Node build. The compact build rejects executables at or above 20,000,000 bytes. Use `--output <path>` to benchmark a candidate before replacing the release.

The first build fetches pinned dependencies into `%LOCALAPPDATA%\DeskHopperBuild`. It compiles OpenCV’s core, image-processing and Python modules with the CPU dispatch paths enabled, then packages the bindings used by the detector. The packaged selector uses the same NumPy weights as development. After changing a training checkpoint, run `python tools/export_selector.py` in the training environment. The builder verifies all five detector profiles and uses the local playground to verify portable inference before creating the executable.

For an A/B check on the shipping detector, run `py -3.12 packaging/bench_detector_pair.py <old-version-directory> <new-version-directory> --output comparison.json` from the project root. It compares uncached results across screenshots and reports both end-to-end throughput and per-case median timings.

This build is unsigned. A public release can sign the finished EXE with the publisher's Windows code-signing certificate.


## Publish a release

1. Check the [project notice](../NOTICE) and [provenance page](../docs/provenance.md) if assets or weights changed.
2. Run `npm test` and `npm run build:desktop` from a clean checkout. Build `--mica` and start the resulting EXE on Windows. Check fly release, clear silk, coin placement, and the behavior settings.
3. Calculate the release hash with `Get-FileHash releases/Mica-Windows-x64.exe -Algorithm SHA256`. Attach the EXE and its SHA-256 to the GitHub release. Mention Windows x64, .NET Framework 4.8 and WebView2 in the release notes.
4. Keep `runs/compact/` inference exports, the synthetic fixture, and the source and build scripts in Git. Keep the packaged executables in release assets. The launcher includes the project license and bundled notices in the extracted payload.
