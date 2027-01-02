# Replay Lab

**Watch, analyze and create GoldSrc replays — in your browser.**

Open a DEM directly or from ZIP, RAR, 7z, TAR and compressed archives. Explore the match from any available viewpoint, study movement frame by frame, or turn a moment into a cinematic clip. No installation or recording upload required.

### [Launch Replay Lab →](https://hlds-run.github.io/replay-lab/)

[Watch a competitive CS match](https://hlds-run.github.io/replay-lab/?example=navi-fx-dust2) · [Inspect a KZ world record](https://hlds-run.github.io/replay-lab/?example=bhop-goldbhop-topoviygus)

## Watch and explore

First-person, chase and free cameras, an interactive 2D overview, match timeline, adjustable playback and A–B repeat.

[![Match playback](docs/media/watch.webp)](docs/media/watch.gif)

<details><summary>Interactive map and playback in motion</summary>

![2D map](docs/media/overview.webp)

![Match playback](docs/media/watch.gif)

![Map navigation](docs/media/overview.gif)

</details>

## Review recorded evidence

Inspect aim history, player visibility, X-ray, sound events and frame-accurate moments. Recorded data and estimates are explicitly distinguished.

[![Review workspace](docs/media/review.webp)](docs/media/review.gif)

<details><summary>See the review tools in motion</summary>

![Review tools](docs/media/review.gif)

</details>

## Analyze movement

Jump Inspector reveals speed, gain/loss, strafe timing, ground contact and recorded inputs when available. Scrub directly on the graphs.

[![Jump Inspector](docs/media/movement.webp)](docs/media/movement.gif)

<details><summary>See a jump analysis</summary>

![Jump Inspector](docs/media/movement.gif)

</details>

## Create cinematic shots

Compose a shot with lens effects, color presets and editable camera paths. Animate position, rotation, FOV and other parameters with independent keyframes.

[![Photo mode and camera path](docs/media/camera-path.webp)](docs/media/camera-path.gif)

<details><summary>See an animated camera path</summary>

![Camera path](docs/media/camera-path.gif)

</details>

## Export clips

Preview the result, then export GIF or video (MP4/WebM where supported), with configurable resolution, frame rate, compression and optional game audio.

[![Clip export](docs/media/clip.webp)](docs/media/clip.gif)

<details><summary>See the clip export workflow</summary>

![Clip preview](docs/media/clip.gif)

</details>

## Built for desktop and mobile

A cinema-first layout keeps the recording central, with analysis tools, layers and advanced controls available on demand.

<img src="docs/media/mobile.webp" alt="Mobile replay" width="240"> <img src="docs/media/mobile-controls.webp" alt="Mobile controls" width="240">

## Compatibility

Replay Lab targets GoldSrc demo playback. Counter-Strike 1.6 HLTV/POV and KZ/bhop are the most extensively tested recordings. Half-Life Deathmatch has experimental neutral-player playback; its Crossfire HLTV example requires a direct download and local DEM/BSP/WAD import. Other GoldSrc games and mods depend on demo protocol compatibility, available map/assets, and game-specific messages. WebGPU and WebGL2 rendering are supported where available.

**Developers:** [Project architecture](docs/ARCHITECTURE.md) · [Build instructions, detailed feature reference and test notes](docs/DEVELOPMENT.md) · [Media provenance](docs/media/README.md)

Based on [moondev10/cstrike_rust](https://github.com/moondev10/cstrike_rust). Upstream copyright and MIT license are preserved; the pinned source dependency is preserved in our [independent mirror](https://github.com/hlds-run/cstrike-rust-upstream).
