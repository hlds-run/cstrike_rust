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
| [styles](../src/browser/styles) and [assets](../src/browser/assets) | Presentation styles, licensed weapon/kill icon sprite, and shared GoldSrc map resolver. |
| [vendor](../src/browser/vendor) | Pinned external browser dependencies and their license notices. |

`src/browser/app.js` is the composition root. It receives data from the decoder
worker and coordinates UI state; independent analysis and rendering logic belongs
in its corresponding domain module. Keep game-specific facts separate from
presentation and label derived information.

## Shared map resolver

`src/browser/assets/goldsrc-asset-resolver.js` is the canonical dependency-free browser module also used by GoldSrc Asset Studio. It checks geometry CRC using the GoldSrc algorithm (excluding the entity lump), normalizes game-relative asset paths, collects referenced WAD, sky, sprite, model and supported sound files, and retains a bounded IndexedDB cache. For a known nonzero demo CRC, a wrong revision is rejected, not substituted. No CRC means the map revision is explicitly unverified. Resource names and map CRC do not prove exact ancillary asset revisions.

Replay Lab automatically looks for unknown map packages in GameBanana through its public API. The browser only requests files via the known provider, accepts archives within size limits, skips flagged submissions, and filters executable/unrecognized assets. For verified Tuscan and Mirage revisions, a SHA-256-pinned public GameBanana CDN endpoint avoids the intermediate redirect lacking CORS; failure falls back to normal search. A pinned public GitHub map archive supplies direct-download map packages where available; one checksum-pinned community BSP fallback is available from Internet Archive. The stock catalog and explicit local map packages remain available; no proxy or backend receives uploaded demos. If a provider disallows browser access or lacks the map, use Local map resources → Import map archive.

Archive extraction uses the same Go/WASM decoder as [GoldSrc Asset Studio](https://github.com/hlds-run/docs/tree/b5dd024c8ac352f58410dd8acc8a35cc2e8606ba/tools/maparchive), in a disposable worker. Versioned runtime script and compressed WASM are checked against SHA-256 pins in `replay-map-archive-worker.js`; the [runtime license notices](https://hlds-run.github.io/docs/map-archive-runtime/v2/NOTICE.txt) apply. Update those pins only after verifying a new Studio runtime. Missing resources are reported, not invented; the existing renderer/decoder can only display or play resource types and recorded effect identifiers it supports. Original FastDL URLs in untrusted recordings are never contacted automatically.

## Direct demo archives

The normal Open control and drag/drop accept DEM, ZIP, RAR, 7z, TAR, GZIP,
BZIP2, XZ and Zstandard (including compressed TAR and standalone compressed
DEM). A disposable v2 archive worker reads the local File without copying it
on the UI thread, returns only validated DEMs and map resources, and can be
terminated on cancellation. The current archive budget is 256 MiB compressed,
256 MiB per extracted DEM and 384 MiB total returned; an uncompressed DEM
opened directly retains the 1 GiB limit. One valid DEM opens automatically;
for several, the native dialog selects one. A bundled BSP is used only
when its filename and available recorded geometry CRC match; otherwise
normal stock and public resolution remain in effect. Archive contents are
never uploaded as part of this flow.

The loading panel shows recording, map assets and 3D preparation independently.
Streaming transfers report measured bytes and estimates only when a reliable
denominator exists; decoding without a known total is indeterminate and
reports actual processed frames. The first local 3D preview uses an early
stored sample (approximately sample 20) without seeking over an explicit
link or a position the user has chosen. The original, attributed
`kz_shrubhop_h.zip` community map package is available under
[`public/map-packages`](../public/map-packages/README.md), pinned by SHA-256
and GoldSrc geometry CRC.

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
