# Replay HD texture pack v1

The optional HD texture layer replaces **only uploaded images**, preserving BSP
geometry, texture UVs, palettes' binary cutout masks, lightmaps, original sky if
not supplied, the recording's camera/state and the original texture gamma.

Original is the default. The replay verifies the recording's map CRC in its
normal map loader, and matches the pack to the exact SHA-256 of the loaded BSP
and resolved merged WAD. Missing or invalid packs fall back to original images.
No model inference, shader changes, external JavaScript or uploads occur when
enabling the layer.

## Catalog

A same-origin per-map manifest lives at
`hd-v1/<map>/manifest.json`, relative to the replay HTML page (not its immutable
runtime directory). Each manifest is self-contained:

- `version: 1`, lowercase `map`, `bspSha256`, `wadSha256` (null if no WAD),
  `model: {name, sha256}`, optional provenance/license.
- `textures` entries: `index`, `name`, original `sourceWidth`/`sourceHeight`,
  exact 4× `width`/`height`, `path: textures/<index>.png` (or WebP),
  `bytes` and SHA-256. Texture index is the original BSP texture slot.
- Optional `skyName` and a complete `sky` array of six entries with indexes
  0–5 in `rt,bk,lf,ft,up,dn` order, same dimensions/hash fields, path
  `sky/<index>.png` (or WebP), and source TGA `sourceSha256`. Sky replacements
  are applied only for the same six original files.
- If images are not individual files, a `payload` lists the full concatenated
  image bytes and SHA-256, with `path: textures.bin` or ordered `parts`:
  `[{path:"part-0.bin",bytes,sha256},...]`. Entries then include
  `packOffset` relative to the complete payload. Offsets must form contiguous,
  non-overlapping ranges with no extra bytes. Parts are maximum 2 MiB each.

Manifest, payload, chunks and each image are verified; image headers/dimensions
are checked before decoding. Texture source name, dimensions, and each binary
alpha pixel are checked again by the Rust renderer. The original bind groups
(and original cubemap if replaced) are retained for exact restoration on Off.
Uploads are paced and bounded (192 MiB decoded RGBA, 128 MiB compressed pack,
2048 max image dimension). Chunk fetches are at most three concurrent and
content-addressed for the browser HTTP cache.

## Local file

The same manifest and concatenated payload are accepted in a single
`.hdpack` file: bytes 0–7 are ASCII `GSHDPK1\n`, bytes 8–11 are the unsigned
little-endian UTF-8 manifest length, followed by that exact JSON and payload.
Choose the file locally in Observer settings. File content is never uploaded.
