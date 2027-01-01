# Replay Lab architecture

Replay Lab is a browser application, not a hosted backend. The Rust engine
runs as WebAssembly; JavaScript coordinates playback, presentation and tools.
Your DEM stays on your device.

## Repository layout

| Directory | Responsibility |
| --- | --- |
| [upstream](../upstream) | Pinned Git submodule of the independently preserved Rust engine mirror. Do not edit it for Replay Lab changes. |
| [patches/engine.patch](../patches/engine.patch) | Modifications to existing upstream engine files only. |
| [src/engine](../src/engine) | Replay Lab-owned Rust/WASM adapter crates and additional engine modules, overlaid onto the pinned checkout. |
| [src/browser](../src/browser) | Editable browser source, grouped by responsibility. |
| [tests](../tests) | Unit, recorded-fixture and real browser regression tests. |
| [tools](../tools) | Diagnostic, map/asset and pack-generation utilities. |
| [scripts](../scripts) | Materialize, build, stage and verify a release. |
| [public](../public) | Generated deployment files, approved public examples and historical releases. Never edit runtime files here directly. |
| [docs](.) | Architecture, UI principles, development and feature reference. |

## Browser modules

| Module | Responsibility |
| --- | --- |
| [playback](../src/browser/playback) | DEM import, decoder worker, clock, recorded metadata, examples, spectator director. |
| [render](../src/browser/render) | WebGPU/WebGL2 renderer adapter, worker, HD textures and render overlays. |
| [camera](../src/browser/camera) | Free camera and viewport zoom. |
| [hud](../src/browser/hud) | Match and player state, chat/HUD messages, recorded settings and input display. |
| [radar](../src/browser/radar) | Map geometry, overview, measurements, buy zones and 2D layers. |
| [review](../src/browser/review) | Aim, recoil, protocol/evidence inspection, bookmarks, repeat and event analysis. |
| [movement](../src/browser/movement) | Speed, ground contact, jump analysis, movement technique detection. |
| [photo](../src/browser/photo) | Camera keyframes, optics, grading and image/video export. |
| [audio](../src/browser/audio) | Game sound playback and Sound ESP. |
| [ui](../src/browser/ui) | Controls, context menus, layouts, shortcuts, fullscreen and performance display. |
| [styles](../src/browser/styles) and [assets](../src/browser/assets) | Presentation styles and the licensed weapon/kill icon sprite. |
| [vendor](../src/browser/vendor) | Pinned external browser dependencies and their license notices. |

`src/browser/app.js` is the composition root. It receives data from the decoder
worker and coordinates UI state; independent analysis and rendering logic belongs
in its corresponding domain module. Keep game-specific facts separate from
presentation and label derived information.

## Data flow

```mermaid
flowchart LR
  DEM[Local DEM / public example] --> W[Decoder worker]
  W --> WASM[Rust WASM decoder]
  WASM --> W
  W --> App[Playback composition root]
  App --> HUD[HUD and overview]
  App --> Review[Review and movement]
  App --> Render[Render worker / renderer]
  Render --> Canvas[WebGPU or WebGL2 canvas]
  App --> Photo[Photo and clip export]
```

## Edit, test, publish

1. Edit the appropriate `src/browser` or `src/engine` module (engine patch only for existing upstream files); add tests in
   `tests`. If adding a source file, register its staged name in
   `scripts/browser-layout.json`.
2. Run `./scripts/materialize-source.sh /tmp/replay-source`. This reconstructs
   the pinned Rust source and a temporary `web/` build directory. The regular
   module imports in the canonical source are mapped to the established flat
   runtime/test layout solely at this staging boundary.
3. Build the WASM packages and run the [developer instructions](DEVELOPMENT.md).
   `./scripts/check-release.sh` reconstructs and byte-compares the active public
   release, and runs its selected regression suite.
4. Publish only the resulting static content in `public/` using the Pages workflow.
   `public/legacy-flat/` is expanded at deployment to keep cached historical
   entry points alive. Content-addressed releases retain their original URLs.

The staged compatibility layout is deliberate: this source reorganization
does not change the active renderer, game behavior, module bytes or public
paths. New architecture work can now be performed on readable browser modules
without editing a monolithic patch or generated release files.
