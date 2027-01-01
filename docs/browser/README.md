# Replay Lab

An independent browser adapter for [moondev10/cstrike_rust](https://github.com/moondev10/cstrike_rust),
pinned at `1a5d346ad94e904e6411af10c9c466e40eaab69a`. Upstream copyright and MIT license are preserved.

## Status

### Cinema viewing interface

The compact transport and integrated round timeline are always the primary
navigation. Three viewing profiles share the same recording, playhead, player
selection, camera mode, zoom, and playback speed:

- **Match** — normal broadcast viewing, quick 2D/3D, X-ray, camera, director,
  scoreboard and playback controls.
- **Review** — promotes No Recoil, No Spread, Aim history and Sound ESP to a
  dedicated strip; the Match and Review analysis-option values are remembered
  independently for the current browser session. They are off by default.
- **Clean** — hides observer HUD, X-ray, labels, radar and review aids; restores
  the previous profile's settings when returning to it. Recorded world effects
  and audio remain part of the demo.

**Layers** groups players, radar/grenades and HUD visibility. The same panel
has Watch (camera and player selection, round actions, chat/share/help),
Review (analysis controls and duration), and Settings (display, audio and
local assets). Settings → Advanced → Experimental contains the optional HLTV
recoil estimate; Settings → Advanced → Recorded data contains the event
inspector and recorded settings. Configuration inputs are moved, not cloned,
so shortcuts and every existing renderer/decoder action use the same state.

On phones, the Controls button opens a touch-sized sheet with the same four
groups. Portrait uses an undistorted 16:9 video followed by transport and a
selected-player card; the roster is expandable. Landscape fits transport into
the viewport, places the compact player card away from the reticle, and
moves secondary actions to the sheet. Fullscreen retains idle-hide behavior.
The 3D viewport remains independent of the timeline and radar wheel gestures.


- Real protocol 5 / network 48 HLTV demo decoding in Rust/WebAssembly, local to the browser.
- 2D BSP geometry, historical roster and identities, recorded team/score/health/death/FOV/attribute
  messages, round outcomes, seek, speed, kill and round navigation and mobile controls.
- Lazy Rust WebGPU 3D rendering (upstream gs-render, gs-formats, gs-studio and gs-world).
  Textured BSP, sky, additional WAD import, player models, recorded world entities, follow/chase
  cameras, lighting controls, and brush transforms when the recorded geometry CRC matches the BSP.
- Recorded sky color/direction, light-style patterns, far plane and wave height feed the renderer's
  native lighting calculations. Replay defaults are gamma 2.2 and brightness 1.0, with no
  artificial minimum model-light boost. Controls allow adjustment and reset.
- Movement and angle interpolation only between safe matching samples; no interpolation across
  teleports, changed model/solid/hull, or gaps. Gait phase is reconstructed using native player-blend
  calculations and the model's recorded sequence. Viewmodel animations use recorded client events
  and the shared native event choice table, with right/left-hand controls and sniper zoom hiding.
  The reconstructed first-person weapon uses the camera basis, with projection-invariance
  regression tests for pitch, yaw, roll, translation and desktop/mobile aspect ratios.
- Broadcast, classic spectator and clean HUD modes; recorded health, team scores, weapon,
  round clock, C4/VIP/defuse/death attributes when supplied. No invented health, money or ammo.
  The classic crosshair follows native HUD rules for known fields; the default sniper optic is a crisp resolution-independent vector reticle, with an optional original stock sprite.
  A cached relief-shaded BSP-derived radar defaults to static standing/crouch hull reachable floors, seeded by actual spawn entities and sampled recorded player positions on a CRC-matched map. A bounded walkability sketch masks technical roofs and detached geometry; doors/ladders/game logic may still limit accuracy, and All surfaces remains available. It shows recorded players, headings, bomb sites,
  recorded bomb markers and supported effects. The icon-based observer HUD has team-number
  hotkeys, tabbed score/details/duels/weapons/economy scoreboard and actual round-outcome strip, K/D ratio and recorded ping,
  real team-color X-Ray hidden-player contours using posed body/weapon triangles, depth-tested mask and resolution-aware edge composition (replay only), and responsive fullscreen
  layout. Missing money, inventory, damage remains unavailable; ADR is intentionally omitted; held weapons do
  not imply a complete loadout. Action progress and recorded flash blindness appear only for
  an identified recorded recipient.
- Game sound effects: actual server sound/static/stop messages and recorded fire-event scripts,
  resolved through the recorded precache and the existing approved catalog. The browser uses
  a bounded cache and native linear stereo attenuation, pitch, volume, channels, pause, seek,
  speed and mute. Only identified stock discrete effects and stock CS radio/round announcements from recognized SendAudio receipts may be loaded; no music, player voice or arbitrary demo paths are fetched. Radio is centered, uses the recorded pitch, and is not inferred when a POV/HLTV did not receive it. A separate bounded receipt index retains up to 20,000 recognized radio messages independently of the ordinary effects budget; player voice, custom sounds and unknown sentence tokens remain excluded. The protocol is the stock byte/string/short SendAudio message (see [ReGameDLL_CS radio and round broadcasts](https://github.com/rehlds/ReGameDLL_CS)); approved radio WAVs are resolved from the existing stock manifest. No game audio or model assets are bundled. The observer equipment icons are attributed in `replay-weapon-icons.md`.
- Older or unavailable WebGPU implementations fall back to the lazy WebGL 2 renderer, then 2D
  if neither GPU backend is usable. Sound effects can play in
  2D as well. Recorded POV uses the recorded refdef origin, angles and FOV, recorded
  viewmodel resource, gun origin and animation sequence when present; gun orientation
  is reconstructed from the recorded camera. Follow view remains an approximation
  of server-recorded viewpoint, not exact client POV.
- Native-default estimated HLTV in-eye bob and viewmodel angle motion using recorded origin-sample velocity; exact recorded local POV is authoritative, without extra bob. Optional stable motion.
- Grenade trails follow actual successive recorded projectile model origins, with owner-team colors where available and independent G toggle. Entity-slot reuse, gaps and teleports split tracks. The Help overlay lists supported keys including exact sample-step, round seeking and player navigation.
- Four-sample MSAA where supported; world and opaque brush point traces prevent depth-independent glow sprites from shining through walls. Recorded temporary-entity sprites and light events,
  studio muzzle events, and shell models from recorded fire events. Recorded sparks and streaks reuse native tracer geometry; missing RNG and dot texture are approximated. World decal names are resolved from server messages/resource lists, placed using the native renderer on CRC-matched maps, and reset/rewound by recorded decal-reset events. Player decal events use the native stock fallback where the original custom image is not recorded. Custom logos without their image bytes are not reproduced. Client-only trajectories and random variants are estimates; unsupported events remain unsupported.
  The client RNG, some client-only animation, stance/input flags, exact scope arc texture,
  ambient/static sign-on effects and local client information may be absent from HLTV.
  Client-event sound/animation variants use the original choice table with a deterministic
  replacement for unavailable RNG state. This is not a claim of pixel- or sample-identical
  playback to the original Valve client.
- No server connection. GoldSrc UDP cannot run directly in a normal web browser.
  Live HLTV requires a separate datagram gateway and browser transport adapter.

The local DEM and BSP never leave the browser. The decoder runs in a disposable worker
with a 1 GiB local DEM limit, bounded 8 MiB upload chunks, a 1.5 million
entity-frame guard, cancellation and an inactivity watchdog. The file is read
in the worker rather than copying the complete buffer through the UI thread.
Large recordings still require sufficient browser memory; unsupported or
malformed records can be rejected independently of file size. A size-stress
test uses a sparse fixture created with `python3 web/test-large-demo-fixture.py
source.dem large.dem --size-mib 1024`: the original playable packets remain
unchanged and padding is placed after the final section terminator. The
browser test opens the 1 GiB fixture, seeks, cancels and reopens the same file,
then opens the original recording; it rejects a synthetic file above 1 GiB.
This verifies size handling, not the memory footprint of a full 1 GiB match. When supported,
3D initialization, asset decoding, model skinning and rendering run in a separate
OffscreenCanvas worker. Only one frame request is in flight; newer frame requests
replace the pending presentation. Model downloads/uploads are bounded to six at a
time. Main-thread rendering remains available automatically and in Observer settings. Stock maps
are fetched from the existing HLDS.run catalog and SHA-256 checked. The stock map version
may differ from a historical demo; matching local BSP/WAD import remains in advanced settings. No recorded console
commands are executed. Browser audio starts only after a user gesture.

## Reproduce the build

Clone upstream at the pinned commit, apply `source.patch` with
`git apply --unidiff-zero source.patch`, install Rust 1.96 and
the `wasm32-unknown-unknown` target, plus wasm-bindgen-cli 0.2.130:

```sh
cargo build --locked -p cstrike-web -p cstrike-web-render --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir web/pkg target/wasm32-unknown-unknown/release/cstrike_web.wasm
wasm-bindgen --target web --out-dir web/render-pkg target/wasm32-unknown-unknown/release/cstrike_web_render.wasm
gzip -n -9 -c web/render-pkg/cstrike_web_render_bg.wasm > web/render-pkg/cstrike_web_render_bg.wasm.gz
cargo build --locked -p cstrike-web-render --features webgl-fallback --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir web/render-gl-pkg target/wasm32-unknown-unknown/release/cstrike_web_render.wasm
gzip -n -9 -c web/render-gl-pkg/cstrike_web_render_bg.wasm > web/render-gl-pkg/cstrike_web_render_bg.wasm.gz
node web/split-renderer.mjs
node web/test-parity.mjs
python3 -m http.server 8080 --directory web
```

Open the development page in a normal browser. No backend is needed for replays.

### Deploy a coherent static release

After the above build and renderer split, run
`node web/package-release.mjs /path/to/cstrike_rust`.
The packager copies the complete runtime (including decoder, renderer, worker modules,
styles and icons) into one content-addressed `releases/<id>/` directory and updates
the stable `index.html`. Relative module and asset URLs stay inside that release;
example and Share links remain at the stable site URL. Publish the entire directory
and index together. Do not remove older release directories or the legacy flat files
while cached HTML or open tabs may still need them. Git reuses identical binary blobs;
the browser downloads only the assets needed by the selected release and renderer.
The source `web/` directory remains directly servable for development.


## Verification

The public test fixture `navi-vs-fx-iem5eu-third-1101231211-de_dust2.dem` from
[VitalyArt/hltv-demo-parser](https://github.com/VitalyArt/hltv-demo-parser/tree/master/test/phpunit/unit/demos)
was decoded locally (not redistributed): 28,175 entity frames, 251 kills,
49 recorded round-outcome/restart messages, 41 distinct outcome markers,
30,366 server sound/stop messages and 4,228 recorded client fire events.
The approved stock Dust2 geometry CRC matched the recording (1159425449).
All 69 identified effect files were present in the approved catalog; browsers played
actual non-silent PCM from those files.

Native tests for the HLTV/protocol/formats/studio/client adapters passed. A real-demo
timing test sampled 601 points with no future-snapshot state and 2,884 interpolated
player pairs. Chromium 158 with WebGPU (SwiftShader), at 1440 and 390 CSS pixels,
verified textured rendering, actual event-driven viewmodel sequence, camera hand,
recorded zoom scope, health, score/round navigation, seek, playback, mute, audio
output and 2D return. Desktop reopened the demo. Chromium 131 successfully renders textured 3D through
WebGL 2 when the modern WebGPU feature preflight rejects its implementation.
The raster cache remains stable while seeking. The visual regression
`web/test-viewmodel.mjs` isolates actual weapon pixels by subtracting an
identical frame without a weapon, then checks the screen-space bounds and
visible area at five pitch/yaw combinations. With an authorized local BSP,
WAD, model catalog and Playwright installed, run it independently for
`BACKEND=webgpu` and `BACKEND=webgl2`. Set `REPLAY_BSP`, `REPLAY_WAD`,
`REPLAY_ASSETS`, `REPLAY_CATALOG` and optionally `REPLAY_URL`, `CHROMIUM`
and `CHROMIUM_FLAGS`.
The worker path is also verified on both GPU backends, including fallback to the
main thread without OffscreenCanvas transfer. `web/test-render-worker.mjs` uses
the same environment variables as the visual regression plus `REPLAY_DEM` and
records frame delivery, UI frame intervals and long tasks. Repeated five-second software-rendered comparisons had variable CPU render-call
timings and no consistent frame-throughput or UI-frame-interval improvement.
Worker rendering isolates the UI from CPU-side work; physical
Safari, Android GPUs, real GPU throughput and original Valve client screenshot
parity are not yet verified.

### Event inspector

Open **Events** after decoding a DEM to inspect the actual framed service messages, registered user messages, client event scripts, temporary entities and demo container records. Filter by name, category, opcode or playback coverage. Select a message to page through indexed network timestamps and seek to an individual occurrence. Counts include sign-on records and packets without entity snapshots; nested categories overlap. Coverage is partial where known fields are decoded, not proof of exact visual parity or playback support. Demo container records are independently indexed in directory order, retaining the exact original file clock, frame number and byte offset. Their clock is separate from network playback and never used to seek directly. An original local event may also have an independently matched playback frame and scheduled cue time, when its exact numeric command body is unique in both the file and stored frame stream. Expand records for recorded numeric local-camera, client-data, animation, local-event and sound metadata; network content, command text, sound sample names and opaque client-DLL buffers are never exported. The independent index covers up to 200,000 finite-time DEM records and scans up to 1,000,000 complete records within validated non-overlapping directory sections; incomplete framing, scan limits and bytes after a section terminator are explicitly marked; trailing bytes are not interpreted as records. No arbitrary message payload text, player voice, executable console commands or client-DLL data is exposed or executed. Timestamp indexing is capped at 200,000 per message type and 1,000,000 total; counts continue independently. Malformed/unrecognized framing can end decoding and is not included in successful message counts.

### Stored entity snapshots

Open **Events → Inspect current frame**, or filter the inventory to **Entity snapshot → Stored entity frames** and choose **Inspect entities** on a frame. The explorer reads the retained decoder state directly (at or before the current playback time), rather than the interpolated rendering output. Navigate between actual stored frames and seek to a selected frame separately. Entity pages are limited to 16 rows and can be filtered by exact entity ID, model identifier or player/entity/custom kind. Expand an entity to see only the numeric fields declared in its registered delta schema, or expand the schema to inspect recorded type flags, offsets, bit widths, multipliers and declared sizes. Export the current page with frame/source metadata and schemas as JSON. Strings, unsupported or out-of-bounds fields are explicitly unavailable; absent fields such as unrecorded health or velocity are not synthesized.

Stored frame sequence IDs are distinct from source incoming packet sequence numbers. Where present, the original svc_time and full/delta entity service, delta sequence byte and decoder-resolved base frame are retained alongside the playback-adjusted timestamp. This is a decoded state snapshot after the Core stored representation, not an exact list of the fields transmitted in that network delta. Inherited/baseline values and codec recompression may be present. Invalid source/stored framing is reported rather than displaying zero-filled state. Snapshot pages are decoded lazily, without buffering all entity records or loading any model paths from the inspector.

**Packet delta:** switch the frame explorer to Packet delta to inspect the actually transmitted entity entries separately from the retained decoded state. Full/add/update/remove entries preserve their true on-wire field mask, byte count, original packet payload offset/length, baseline provenance and original decoded numeric values captured before stored-state recompression. Fields absent from the mask, including inherited values, are not listed. Remove markers have no mask or field values. Schema versions are captured at successful registration and exposed by svc_deltadescription as well as by entity entries. Unknown types, string values, invalid source framing and unavailable schema versions are explicitly omitted or marked. The trace is bounded to 48 MiB of retained record/value storage and 128 schema versions (up to 64 fields per version, with the original field count exposed); a capped packet is labeled. The model filter in Packet delta matches only an actually transmitted model index, not an inherited model.

**Local POV client/weapon deltas:** select Service → svc_clientdata, expand an occurrence and click Inspect original client / weapon delta. The receipt is fetched lazily for that exact packet and includes its source offset, delta sequence, recorded local recipient, client-data field mask, weapon-data record indices and actual transmitted numeric fields. The original local weapon index is not replaced with an inferred weapon ID. Fields absent from the mask, private strings (including physinfo), and missing weapon records are not synthesized. Export a receipt directly or include opened receipts in the page export. HLTV does not provide equivalent recipient-local client-data packets. Retention is bounded to 16 MiB, 200,000 packets and up to 64 weapon entries per packet; truncation is shown.

**Recorded local equipment in the HUD:** the recipient-local client and weapon-data receipts can supplement the original CurWeapon/AmmoX messages. A small equipment timeline follows the actual referenced delta-base frame, retaining only explicitly observed weapon IDs, clip values, inventory bitmasks, and reload flags. It is not a chronological guess at the weapon index; an unavailable base or unknown mapping clears the inherited knowledge. The original CurWeapon report wins at equal or newer playback time, while a strictly newer selected local packet clip can fill a missing/stale report. Reserve ammunition still comes from AmmoX only. Explicit zero active/inventory and removed weapon IDs clear state, and rewinding rebuilds the same result. ResetHUD alone does not erase confirmed packet equipment (some demos send it again without retransmitting weapon IDs). HUD tooltips identify the original clip/reserve source; a reload chip appears only for an explicitly recorded local reload flag. No HLTV recipient or inventory is inferred. The recorded model and render camera are untouched.

### Compact mobile playback and contextual scoreboard

On a small screen, opening a recording collapses the example list and secondary toolbar controls. The **Examples** and **Controls** buttons reveal examples and grouped actions without reloading the recording; playback, kill navigation, speed, 2D/3D and fullscreen remain directly reachable. Both the HUD and primary controls fit the first viewport at typical phone sizes. A single-player local POV no longer duplicates its lone roster card on small screens; the observed-player HUD gets more room. Local recordings without recorded match evidence display a map and POV playback clock rather than an invented competitive round. The POV timeline begins at the first stored frame matched to an actual Playback-directory network packet (sequence and view bytes), not a sign-on snapshot or the server clock origin. Older absolute decoder timestamps remain available to protocol inspection. Both radar canvases use the recorded local simulation position when the recording is in the player’s own view; CRC-matching maps include these positions as reachability seeds, including disconnected KZ platforms. HLTV and local recordings with recorded team/match evidence retain the match scoreboard.

Fullscreen uses native element fullscreen where available. If unavailable or rejected, immersive view fills the visible browser viewport while leaving browser chrome to the browser. The same fullscreen button or Escape exits that fallback; no recording or playback state changes.

### Recorded temporary effects

Blood sprites, short particle streams, and destructible-prop fragments use the recorded temporary-entity messages and approved visual assets. The pinned native effect routines are sampled from a deterministic event seed and the map's static collision hull; exact client RNG, frame timing, unrecorded entity collisions and base palette are not recoverable from the DEM. For the observed blood color indices, the viewer uses an explicitly approximate muted red color ramp; other indices are omitted rather than claiming exact color. Rendering is bounded for dense or malformed recordings. The recorded asset names are preloaded when opening 3D.

**Bullet marks:** many GoldSrc HLTV recordings contain the client fire event but no original client decal trace. The optional Recorded + estimated setting projects supported recorded visual events onto the first solid static surface of a checksum-matching BSP and rejects placements that may intersect recorded entities or map brushes. It does not simulate damage, penetration, missing random multi-pellet events or exact hit positions. For a local POV, only original zero-delay command-6 events with a valid same-frame local refdef and recorded viewheight are eligible; client-view angles stay in their recorded convention. Actual recorded decals are always kept separate and restored after round resets and seeking. Select Recorded only to disable estimates. A mismatched or unverified BSP never receives estimated marks.

**Player spray logos:** recorded TE_PLAYERDECAL positions and any recorded customization MD5 history are retained. The Settings → HD textures & local resources panel reports spray placements and known logo digests. A user-selected local `custom.hpk` is read only in the browser: only recorded digest matches are parsed, the WAD image bytes are re-hashed and validated, and unrelated cached images are ignored. If the demo omits custom logo digests or images, a user can explicitly assign a local `tempdecal.wad` to a recorded player slot as an unverified visual replacement. Missing custom images are not fabricated; an ordinary recorded stock decal retains the original native fallback. The matching BSP checksum is required for placement.

**ClCorpse and Brass:** the viewer retains explicit recorded player corpse origin, orientation, studio sequence, bodygroup, and animation offset, and removes corpses at recorded round decal-reset events. It uses the real stock model animation, not a generic death pose. The recorded origin is retained; unrecorded client-only falling and sinking are not reconstructed. Direct recorded Brass shell messages take priority over nearby inferred shell events. For eligible local command-6 fire events, the viewer estimates the shell attachment from the original event-time refdef, matching stock viewmodel and preceding recorded/derived model animation, not the current playback pose. Its own-eye cosmetic appearance uses a deterministic native-range midpoint and the selected hand, and is omitted on an unmatched BSP. Original attachment results, client RNG and collision timing are not recorded.

**Lighting:** brighter replay defaults (gamma 2.7, brightness 1.5, minimum studio-model ambient 48, 75% shadow lift). The optional replay-only lightmap curve preserves black and full-light endpoints and does not change the sky, HUD, or emissive surfaces. Native lighting disables this curve and ambient minimum; the renderer preserves native texture upload gamma.

**X-ray occlusion:** capture player triangles against the world/opaque-brush depth before drawing any studio models; subtract visible player coverage during composition. Visible model triangles cannot generate self-occlusion contours. Name labels are restricted to actors whose sampled bounds are entirely obstructed by map geometry. Partly hidden models can retain only the genuinely occluded contour.

Smoke deployment is indexed from a recorded CreateSmoke event or the recorded stock deployment sound, with matching entity/time/origin used to stop the grenade trail. The smoke sprite cloud is a deterministic visual reconstruction, not transmitted particle state. For HLTV, optional white flash transitions use recorded deployment sounds and player poses at that timestamp; these are explicitly labeled visual estimates, not actual per-player blindness. Recorded POV ScreenFade always takes precedence. Settings → Advanced → Rendering & map fidelity → Flash effect can disable estimates. Keyboard actions show a compact temporary notification within the player, including fullscreen.

HLTV camera recoil is an optional, bounded visual transition from recorded fire events and their known script offsets. It is not the original continuous client punch state. The original POV refdef contains the recorded camera movement; the opt-in No Recoil view uses valid pre-shake recorded local client angles and simulated eye position where available.

### Public examples

Open any of 18 curated examples directly (or share its `?example=` link), including [Na’Vi vs Frag eXecutors — Dust II](?example=navi-fx-dust2), [KZ Highblock](?example=kz-highblock), [Aztec](?example=aztec-public), [Inferno](?example=inferno-public), [Assault](?example=assault-ak47) and [Dust II 2×2](?example=dust2-2x2-pov), and [f0rest — FASTCUP Nuke (2022)](?example=f0rest-nuke-2022). The examples list is searchable, scrollable and collapses during playback. The browser downloads pinned original public recording files from exact approved sources only when selected, validates their expected size and SHA-256, decodes locally, and starts playback in 3D when available. The KZ fixture includes its exactly matching public BSP and sky textures from the same upstream repository. The Goldbhop 01:25.32 world record by topoviygus is the sole same-origin demo archive, with the original [Kreedz record #1175](https://kreedz.com/record/bkz_goldbhop/watch/1175) credited because its download is not CORS-enabled. No custom map resources are redistributed. Original source links appear beside the examples. The public **Share** control copies a link to the current elapsed replay moment and selected player, opening paused when followed. Direct links use `?example=<id>&t=<elapsed-seconds>&slot=<player>&paused=1`; POV links with a corrected start include `clock=playback` to identify the normalized clock. Older links without it continue to use elapsed seconds from the original first decoded frame. Normal example links retain autoplay. Only approved pinned public examples are shareable; local files and manually replaced maps are never uploaded or encoded into a URL.

Recorded HLTV director commands are decoded as typed data in Event Inspector. Watch → Follow director uses recorded primary targets when present, with reconstructed first-person/chase viewing; selecting a player or camera manually overrides it. Explicit recorded camera cuts and waypoint data can produce a roaming camera (interpolation is derived from the recorded points). Recorded spectator counts appear in Observer. Recorded slow motion independently applies actual svc_timescale transitions to playback speed and game-effect scheduling. Unsupported or absent director targets are labeled, and embedded director text, music, sounds or commands are never executed.

HUD metadata includes recorded per-player location/observer flags, original ShowTimer and bomb indicator state, local Health/FOV and status-icon messages, and recipient-local damage received (without an invented attacker or ADR). Generic reload cues are reconstructed only for an explicitly recorded local recipient, never assigned to HLTV players without a slot. The inspector also retains original NVGToggle, FlashBat, Flashlight, Train and HideWeapon fields. The local visual-state timeline respects original client reset and identity changes; it never attributes these recipient-less messages to a player on HLTV. In a recorded local POV, broadcast details expose an active NVG toggle and nonzero train HUD position; flashlight battery and buy-zone status are retained only in Inspector, while Classic honors the recorded hide-all and crosshair/weapon visibility flags for the aim overlay. A recorded NVG-on toggle uses the original default green tint and red crosshair color, plus a reconstructed dynamic light with a fixed midpoint of the native random radius range. The user's adjustment and native random sequence are not recorded; no flashlight beam is inferred. The three public test recordings contain only NVG-off, full battery and zero train position; enabled presentation is exercised with clearly synthetic test messages, not claimed as an observed gameplay sequence.

Event Inspector occurrence rows can be expanded to inspect safe typed packet fields and export the current page as JSON. User, client event, sound, temporary entity and director data use the original packet timestamps where available. Duplicate timestamps are matched by occurrence ordinal only when counts agree, otherwise records are explicitly grouped. Sign-on and separate demo clocks are not fabricated into playback positions. Unknown or excluded fields are labeled instead of exporting raw bytes, chat, commands or embedded media. The inspector separates type-level coverage from per-occurrence data. Numeric menu, MOTD and status-message headers are retained while their text is omitted, along with sign-on, resource-request, extra-info flags and original baseline packet summary counts. The original `svc_resourcelist` receipt also exposes the separately indexed precache records, resource types, wire flags, download sizes, validated asset names and original consistency index encoding. Custom checksums/reserved bytes and non-effect audio names are omitted. The resource inspector compares recognized paths with the existing stock catalog without fetching them, and marks catalog presence independently of the recording's historical asset revision. Across the three actual fixtures all 2,500 entries and 62 consistency entries were independently checked against the original wire packet. Expand an available `svc_spawnbaseline` occurrence and choose **Inspect original baseline entities** to view the original zero-state delta masks, selected numeric values, registered schema version and exact source packet reference. Regular entity IDs and their two-bit type headers are distinct from instanced baseline indices, which have neither header field. Absent or string fields are not inferred; receipt storage is bounded and explicitly labeled. The three pinned actual recordings have 305 regular baseline entries and no instanced baselines; an independent bit-level comparison covers all 3,065 numeric fields, and a synthetic native fixture checks instanced framing. HLTV zero-payload clientdata markers are explicitly not player data. Local DEM events include the original typed arguments on their separate file clock. On the three pinned test recordings every discovered message type has typed numeric metadata or an explicit payload exclusion; this does not imply every field is available. The per-occurrence detail still reports exact, same-timestamp, excluded or unavailable records.

Local POV prediction command 6 records can supply a client-script cue at the native associated playback frame and recorded delay, with source provenance distinct from server event messages. Recognized weapon scripts use the existing approved game-SFX choice table; the original random sample/pitch variant is not recorded. Original refdef remains authoritative. Local predicted weapon events can supply the native script's animation sequence when the event is newer than the last direct weapon-animation record, rather than holding an outdated idle/reload pose through recorded shots. A direct animation at the same or later time wins, and original frame JSON is unchanged. The event's original random sequence variant is not recorded; the stable native choice table is used. An exact duplicate network event or an actual nearby matching local weapon sample takes precedence. Unrecognized or unassociated events remain inspector data, not inferred effects.

The protocol inspector retains original `svc_event`, `svc_event_reliable` and `svc_pings` packet grouping with source packet sequence and payload offset. Client event entries include their original packet ordinal, presence flags and selected numeric `event_t` delta fields/mask, kept separately from decoded zero-base arguments. Ping entries retain both the zero-based wire slot and the displayed one-based player slot. Packet details expose a compact ping or selected-field table and individual event seeking; full typed JSON remains exportable. No raw payload bytes are exported. Independent original-packet validation checks 6,025 event entries, 35,137 selected numeric values and 4,263 ping entries from the three pinned fixtures. The 5,096 previously time-grouped packet occurrences are individually associated. Across 366,009 indexed occurrence views (overlapping groups), 343,315 have exact association or a stored snapshot, 22,694 are explicitly excluded, and none are time-grouped or unavailable. These fixture results do not imply universal field availability or support for arbitrary recordings.


### Fullscreen transport and spectator labels

Native fullscreen and the viewport-filling fallback retain the match HUD, radar
and weapon display. The seek bar and transport fade after 2.5 seconds of pointer
inactivity, reappear on mouse movement or touch, and stay available during
scrubbing, keyboard focus, or open controls. X-ray labels name both visible
and occluded on-screen players; only depth-occluded model fragments receive
the outline. Recorded ladder, trigger and other invisible BSP brush entities
stay hidden even when transmitted by the demo.


### Large DEM decoding and early playback

The decoder reuses immutable delta schemas instead of deep-copying them per
entity, copies unchanged fields directly from their original byte slices, and
compresses borrowed entity arrays without cloning a complete frame. This is
lossless: the playback and protocol APIs are compared against the previous
version using real recordings, not a reduced event set.

For local DEM files of at least 16 MiB, the worker decodes in short cooperative
slices. After at least 1,000 entity frames and eight seconds of validated
playable content, the actual initial segment becomes available in 2D/3D while
the remaining sequential GoldSrc packets are processed. The timeline only
exposes decoded content; it extends on demand near the buffered end, and
waiting playback resumes when enough content arrives. On final completion
the original full timeline, sound and event indexes replace the preview
without resetting the selected player or playback position. Protocol inspection
and map-dependent estimated marks wait for completion. Explicit public example
links retain exact positions and avoid unnecessary preview overhead.

Run `REPLAY_OLD_PKG=... node web/bench-decode.mjs recording.dem ...` for
alternating three-run WASM benchmarks and `test-progressive-parity.mjs` to
validate final outputs across interleaved preview queries and prefix extensions.
The browser test uses real fixture packets and also tests a deliberately
slowed decode loop for deterministic interaction, cancellation and extension.


### Enhanced sound effects

Sound settings default to **Enhanced clarity**. The approved original mono
stock effects are decoded to floating-point PCM, resampled in a dedicated
worker to the audio device's actual sample rate using a normalized polyphase
windowed-sinc filter, and mixed with continuous spatial gains rather than the
legacy 8-bit channel-volume staircase. A gentle 2 dB high shelf adds presence
without changing the original playback pitch or synthesizing missing detail.
**Classic mix** restores the original-style spatial gain steps and neutral EQ
for comparison. The peak guard remains transparent below its knee.

Approved raw effect bytes are prefetched before the first audio gesture and
while paused or seeking. Playback waits at most 450 ms for imminent cues on a
cold start; the recorded pitch, channel replacement, timing, loop metadata
and volume remain intact. Playback never fetches music, voice, or arbitrary
demo paths. Source files still have their original limits (e.g. 11,025 Hz/8-bit
steps and spray; 22,050 Hz/8- or 16-bit gunshots); resampling cannot recover
frequencies or quantization detail absent from the source.

### Knife animation reconstruction

Knife playback preserves recorded local weapon-animation sequences and explicit
knife.sc animation events. HLTV recordings may omit those local events while
still carrying knife weapon sounds and third-person model sequences. In that
case, the first-person view selects a stock knife animation from the recorded
sound cue at its original time. A player-hit slash or stab sound identifies the
attack family; shared swing-miss and wall sounds do not identify the mouse
button, so those use a generic estimated slash pose (the diagnostic attack type
remains unknown). Third-person playback preserves recorded shooting sequences
and frame fractions; only an omitted attack pose on a knife-aim sequence may
use the recorded cue to select the corresponding stock standing/crouching
attack sequence. No additional sound or muzzle flash is synthesized.

Run `node web/test-knife-cues.mjs` for cue-selection regressions, and
`REPLAY_DEM=... REPLAY_ASSETS=... node web/test-knife-browser.mjs` against the
recorded Dust II fixture for first-person and third-person playback checks.


### Recorded Auto Director and frame-rate preference

The transport bar's **Auto Director** button (A; D is also supported outside free camera) follows the actual stored
target changes or recorded camera cuts; selecting a player or manual camera
disables it. Explicit recorded tracks such as Fastcup's flag-zero
`svc_director EVENT(primary,0)` target selections enable it by default for
HLTV recordings unless the user has selected a player or a shared link names
a specific slot. Generic HLTV highlight events are available through the
manual director switch but do not by themselves imply an exact automatic
camera track. The recorded timeline remains authoritative; this does not
fabricate coverage for kills the original director did not show.

The camera control and physical C key cycle first-person, chase, and free
spectator camera. If a local POV omits the currently observed player's
world entity, chase is unavailable for that frame and the control advances
to free camera without inventing a model or switching to an unrelated actor.
O toggles free camera directly; A/D are movement keys in free camera.

FPS limit defaults to **Off**; 30/60/120 remain optional, locally persisted
browser settings. The actual frame rate is still limited by the browser's
refresh scheduling, device and renderer.

### Smoke-aware observer X-ray

In offline replays, dense reconstructed grenade smoke now occludes the posed player silhouette in addition to BSP geometry. Per-fragment finite sight segments test the same collision-clipped, fading smoke puffs as the effect renderer; unobscured pixels remain unhighlighted. The cloud volume is an approximation of the client particle effect, not an exact recorded particle simulation. Name labels include assigned observer keys (1–5, 6–0) when available.

### Match timeline, statistics and render scheduling

Numbered score-backed round segments use translucent winner-team backgrounds and a strong matching bottom edge (unknown outcomes are neutral), with team-colored kills and striped recorded C4 countdown intervals. The timeline is one direct-manipulation seek rail: click, tap or drag the playhead on the round segments themselves. Click the bomb interval itself to seek to its exact plant time; there are no separate diamond markers. Post-round plant broadcasts do not show a countdown. Unscored outcomes remain separate from numbered match
rounds, and repeated HLTV HUD broadcasts do not create duplicate plant markers. Round summaries open only after a 600 ms stationary pointer dwell (four CSS pixels of tolerance); moving, scrubbing, zooming and scrolling cancel the pending preview. Touch long press and keyboard focus remain available. The scoreboard
shows scored round history between the teams and explicitly distinguishes unavailable armor,
clip and ADR from observed HP loss. FPS Off remains the default: playback coalesces redundant
intermediate work, stops the paused RAF heartbeat, and avoids redundant DOM and resize updates.

The 3D radar uses Auto by default: small on desktop, hidden on touch-first or
compact layouts. Choose Off, Small or Large in settings or toggle with B; the
full 2D map remains available. The overlay has no caption or generic overlapping site labels.
Both map modes use a single C4 pictogram; the planted marker pulses with the replay clock.

### Expanded example catalog and phone layout

The added POV recordings are the public clean/test fixtures from [UnrealDemoRepository](https://github.com/UnrealKaraulov/UnrealDemoRepository/tree/1555ca717f5d909a3d0bb1a4912bf8fb914fb047), plus the [GoldSrc demo graph movement recording](https://github.com/miyakejima/goldsrc-dem-graph/blob/1feafbc922b5a83bf6204065cafa5434b6931a8c/realdem.dem). ZIPs and exact DEM members are both pinned by size and SHA-256; only the selected member is inflated in the browser. The Dust II 2×2 example directly fetches [TheBestPlan’s archived BSP](https://github.com/TheBestPlan/cs16-maps/tree/9d79e0b75d0c38d9c10cdb3528753ea3ee7fa5cf/counter-strike/de_dust2_2x2), CRC-matched to the recorded map, and merges the approved stock Dust II WAD and cs_dust WAD locally. The map is credited to its original author MeDioN; no custom files are mirrored. The download-size label describes transfer bytes (compressed archive size where applicable).

On phones, portrait playback maintains a widescreen 16:9 field and moves the spectator details and two rosters below the game. Landscape uses the available scene with compact, separated score, radar, feed, player and transport regions. HUD raster size follows the CSS viewport and up to 2× device pixel ratio without increasing the 3D render scale.

The compact 3D radar is hidden by default on phones to preserve the game view.

### Spectator camera and recorded settings

Recorded native POV distinguishes the recorder's entity from the in-eye
observer player (clientdata observer mode/target or an explicitly recorded
view entity). The camera's world player and attached weapon are excluded from
first-person rendering, but other players, dropped weapons and chase mode
are preserved. Camera interpolation stops across recorded observer cuts.
HLTV in-eye follow switches to a living teammate after the followed player's
death or absence; the requested anchor is retained for rewind and share links.

The **Recorded settings** disclosure lists validated, allowlisted typed client
cvar assignments from original demo console records, not arbitrary command text
or a reconstructed configuration. Unknown initial values, physical bindings
and per-player HLTV client preferences stay unknown. The native POV additionally
exposes recorded usercmd action bits, movement and camera FOV; these are not
attributed to a remote observed player. Manual playback controls stay independent.

### Movement audio and navigation

The Enhanced audio profile uses a movement-only presence filter for original
low-bandwidth footstep and ladder sounds, deterministic native-style dephasing
of simultaneous remote duplicates, brief cutoff smoothing and bounded prefetch
retry. Original recorded timestamps, pitch and source waveforms are retained;
explosion/gun mix is not subjected to the movement filter. Classic retains
neutral movement gain/filter.

Round chips in TAB and timeline now have compact outcome icons for recorded
objective tokens and corroborated eliminations. Unresolved causes use a neutral
flag. Scroll the timeline with a vertical wheel or pinch to zoom at the cursor;
horizontal trackpad scroll, two-finger touch or Shift+wheel pans the enlarged rail. The accessible native slider is part of the same visible rail and always uses the original absolute playback clock. Reset zoom restores the
full recording. The ` , / . ` (Russian-layout Б/Ю) frame keys advance once for
a tap; holding repeats only after the previous recorded snapshot is presented,
without an operating-system key-repeat queue.

### Aim-focused observer overlays and pickup audio

The reticle is composited last, over the other gameplay HUD layers. X-ray
labels clear the central reticle and smoothly dim when their projected actor
bounds approach aim center (including unscoped first-person sniper view).
The occluded portion of a focused actor receives a brighter team-colored
fill and edge; visible pixels are still excluded by the depth/smoke mask.
Chase, free-camera and Clean views do not use aim focus.

The optional **Player actions** overlay (K) shows conventional action labels
from the recorder's true local POV usercmd buttons when available. HLTV
direction is explicitly labelled as estimated movement from recorded poses;
unknown mouse, jump, use and reload commands are not invented. P independently
controls player index labels.

Recorded item pickup cues are prewarmed and receive a bounded queue reserve
when other audio decodes are busy. Item-channel playback is not interrupted
by independent body-channel footsteps; genuine same-channel replacements
still follow the recording, and no pickup sound is fabricated.

The side roster animates only observed health reductions during continuous
playback with a short trailing damage strip. HP itself updates immediately;
seeking, identity changes, round resets, heals, unknown health and reduced-
motion preferences do not generate a false damage animation.

Recorded impact and spark messages are preferred at their original positions.
When no such particle message was recorded, the existing estimated-surface-mark
option may reconstruct a short metal spark at a checksum-verified first BSP
contact with a conservatively identified metal texture name and recorded shot
event. No exact historical material table or client-predicted impact position
is claimed; the estimate is deduplicated against nearby native events, bounded
in lifetime and disabled in Recorded only mode.

### Broadcast player HUD and recorded map ambience

The observed-player panel is a compact split broadcast card: player name,
HP and health bar, K/D, armor and helmet on the left; team badge in
the middle; active weapon, recorded clip/reserve, stock-capacity magazine bar
where applicable, recorded equipment and money on the right. Missing values
remain marked unknown (including HLTV clip, armor and partial inventory),
and the local POV uses actual client-hud/weapon-data receipts. No player
avatar or country is synthesized. The optional K action panel remains intact.

The Train map's known non-musical static sound effects (dog barks, aircraft,
bird, flies and engine idle) use the original recorded sound events and
coordinates. The exact approved filenames are allowlisted; arbitrary
ambience, music and voice paths remain excluded. Static channel updates
replace the previous named emitter, and seeking reconstructs eligible loops
from recorded start/change/stop history and the actual WAV loop points.
This is playback of recorded sound events, not simulation of map trigger
logic when an event was not transmitted.

Exact approved sign-on static receipts are also retained when absent from
normal playback frames, so initial loops can be restored. Their replay phase
is deterministic relative to receipt timestamps and is not asserted to be
the original client's exact sign-on phase.

### Adaptive compact radar

The compact 3D radar smoothly frames the recorded living players and planted
C4 as they converge, with a wide overview when they are spread out. The
full 2D map remains unzoomed. The static map raster is cached and oversampled
once; panning and scaling do not regenerate BSP geometry. Seeking resets
the focus to the new recorded positions. Planted C4 maintains a fixed-size
icon with a gentle red pulse rather than expanding rings.


### Sky depth and BSP visibility

Original sky surfaces define the directional opening to the distant skybox,
rather than occluding nearer/farther lit geometry at the brush's local depth.
The renderer places those surfaces at the background depth and selects
world-model faces from the camera leaf's compiled potentially visible set
(PVS). Selected material batches are compacted only when the camera leaf
changes. Missing or malformed visibility and cameras outside valid leaves
use the conservative full-world fallback. This preserves BSP geometry rather
than filling gaps with invented surfaces. Tested on actual Dust II poses
with both WebGPU and WebGL 2.

### Weapon deployment

Real weapon-model transitions from continuous living player states now trigger
the stock viewmodel's named draw/deploy animation when explicit timing is
absent. Recorded POV weapon animations and valid prediction/fire/reload
activity take precedence. No new deploy is inferred for a manual spectator
switch, reconnect, death, discontinuity, or a stock/custom asset swap of the
same weapon. Estimated timing is based on the recorded switch timestamp and
model sequence duration; seeking and rewinding do not retrigger animations
at the new playback time. Third-person sequences remain recorded evidence.

### Nuke example

The f0rest FASTCUP HLTV recording from 16 September 2022 is a ranked match
with the former professional player, not a tournament match. Its original
archived DEM (155,474,023 bytes, about 148 MiB) is fetched directly from the
exact [Internet Archive member](https://archive.org/details/officialf0rest-it-is-time-to-play-cs1.6-HLTV-demos)
with a pinned size and SHA-256; no demo is mirrored. The archive's transfer can
be slow. Stock de_nuke CRC matches the recorded map. The original source link
remains available in the examples list.


### Volumetric X-ray chams, health and soft glow

Occluded replay-only silhouettes use the posed MDL geometry and its
bone-transformed normals for close actors: smooth directional illumination
reveals the head, body, limbs and held weapon. A bright inner rim, thin dark
outer contour and a soft team-colored halo remain distinct for contrast against
both light smoke and dark walls. Detail fades smoothly when the projected
standing model covers 4.5–12% of the viewport height; distant players retain
the lightweight flat translucent fill, outline and glow. The LOD adapts to viewport zoom and FOV rather
than physical pixel density. No extra full-screen pass or mask texture is
added. Visible geometry is suppressed by the original world/smoke depth mask. Recorded world HE, flashbang and smoke grenade models use the same occlusion-aware contour and glow, in the recorded thrower’s team color when known (neutral otherwise). Deployed/spent grenade tracks are not marked again.

A confirmed recorded HP decrease starts a 750 ms replay-time damage pulse.
The red zone extends from the model's bottom to the lost-HP fraction (50 HP
fills the lower half). Its height remains fixed as its opacity fades; a new
hit restores opacity and updates the height. Unknown HP never generates a
pulse. Held weapons reuse the player's body height extent. The original
recorded HP remains unchanged in the renderer input.

The killfeed uses Valve’s original CS2 headshot death-notice silhouette (see icon attribution), not a generic target/crosshair. It is shown only when the recorded DeathMsg headshot flag is present.


### Sharper focused radar

Compact radar supports up to 3× device pixel ratio while retaining the
bounded static supersampled cache. A consistently wound vector BSP coverage
mask preserves actual map boundaries and removes triangle seams. Reachable
floor height samples are smoothed conservatively without expanding into
technical islands; the compact outline and bomb-site edges remain thin at
all adaptive zoom levels. The original projection, recorded markers, and
full-map mode remain unchanged. No per-frame map rasterization is added.

### Native-style weapon bob

The reconstructed HLTV in-eye view uses the pinned CS client V_CalcBob
arithmetic and stock defaults (cl_bob .01, cl_bobcycle .8, cl_bobup .5),
using continuous observed player-state time and velocity, not absolute
server time. The gun uses pre-punch input angles and the native forward,
vertical, and angular offsets. Bob continues airborne as in the pinned CS
implementation. Stable is the default and disables estimated bob, retaining
the native rest offset. With original bob enabled and No Recoil stabilizing
the eye, the gun's shared vertical translation is also removed; its relative
forward movement and native angle offsets remain. Native POV keeps the exact recorded eye/gun positions
and view angles; when the observed position differential supports it, a
separate orientation-only estimate recovers the recorded bob term without
assuming private cvar values. Missing evidence remains unknown; HLTV phase
and final POV studio gun angles are estimates, not transmitted ground truth.

### Short sound detail

Enhanced quality gives stock footsteps/landing and knife swings targeted
midrange clarity, and avoids amplifying the spray's already noisy upper
band. Short recorded movement, spray and swing cues receive bounded
lookahead and deadline priority using the existing shared urgent slots.
Very short ramps reduce cutoff/late-start clicks without moving the
recorded timestamp or inventing samples. Classic retains the neutral mix;
non-target gunfire/explosions are unchanged. The stock assets themselves
are frequently 8-bit at 11,025 Hz (steps and spray) or 22,050 Hz (knife);
resampling and EQ cannot recreate absent source bandwidth. Original pitch,
duration and recorded paths are preserved.

### Optional view-direction rays

Enable View direction rays in Observer settings to visualize recorded living
player aim using team-colored, depth-tested world-space ribbons, with a posed
explicit muzzle attachment when available or an estimated eye origin. They
are not recorded shots or hits and require a checksum-matching BSP.

**Camera recoil:** default On preserves recorded camera presentation. Off uses the living recorder’s valid pre-shake cl_viewangles and simulated eye position, removing positional bob and applied shake as well as angular punch. If unavailable, valid recorded punch subtraction is a fallback. HLTV uses stored model angles with no synthetic camera recoil, bob or roll. Remote observer angles can use a present recorded target model; no recorder input is attributed to another player. Chase/director/free views and recorded weapon animation remain unchanged. No raw mouse deltas can be recovered.

**Recorded chat history:** click a transient recorded chat line or the Chat
history control (Y). This read-only viewer uses the same sanitized decoded
text and never sends messages. Up to playhead is the default; All recorded
explicitly dims messages after the playhead. The scroll area has bounded
100-message pages and timestamp buttons seek to playable messages.

### Recorded aim trajectory

Enable Aim history in Observer settings, with a duration of 100–1500 replay milliseconds. Thin fading segments connect recorded view directions to the current camera center. Tiny dots identify actual recorded frames, not interpolated positions. Native local POV uses refdef (optionally without valid recorded punch); HLTV uses stored model angles, not physical mouse input. The history stops at discontinuities and is not evidence of cheating by itself.

### Aim review controls

No Recoil uses the recorded local pre-shake client angles and simulated eye
where validated. For HLTV, it disables synthetic camera recoil and bob and
uses the recorded model direction without roll. Weapon animation and replay
events are preserved. Where only rendered angles are available, the fallback
removes valid punch or leaves recorded data unchanged.
No Spread only freezes the visual crosshair gap, length and opacity at its
resting weapon-specific value; it does not alter recorded shots, bullet
impacts or scope zoom. Both controls are independent and off by default.
They are presentation aids, not reconstruction of unrecorded mouse input.

### Sound ESP

Enable Sound ESP in Observer settings or with Z in first-person 3D. A
small fading ring marks the recorded spatial source of a footstep, shot,
reload, grenade, pickup, impact, door, spray or ambient cue; it can be
seen through geometry and does not indicate actual audibility. Dashed
rings identify known client-script events with recorded positions. Local
centered audio, radio, arbitrary resources and inferred events do not
produce spatial markers. The lifetime is 1.15 replay seconds, bounded to
14 visible markers; seeks and round transitions are deterministic. No
markers are shown in 2D, clean HUD, chase or free-camera mode.

### Observer viewport magnification

Scroll the mouse wheel or use a trackpad gesture over the 3D world to
magnify around the aim, up to 6×; double-click the world or click the
magnification indicator to return to 1×. Touch layouts expose +/− controls.
This is a narrower perspective projection of the same recorded camera,
not a digital enlargement of a previously rendered image. It preserves
recorded weapon zoom/scope state, radar FOV, original view angles and replay
time. The world, models and projected overlays use the presentation FOV;
the HUD and reticle remain screen-sized. This magnifies view-model geometry
along with the world, so the model can leave the viewport at high magnification.
A new recording resets magnification.

### Experimental HLTV recoil estimate

No Recoil removes the replay renderer's extra shake, but server model angles
can already include game punch. Exact input is not present in HLTV. The
optional HLTV recoil estimate (default off, No Recoil required) displays
an amber estimated direction marker between uniquely matched consecutive
AK47 shots with valid event punch anchors and a continuous recorded actor.
The bounded reverse-decay approximation leaves the actual camera, reticle,
recorded aim history and shot events untouched. It vanishes when evidence
is insufficient, including after the final shot; do not treat it as raw
mouse input or a cheat-detection verdict.

### Player trajectory trail

Layers → Players → Player trail (Chase) shows up to three seconds of stored
actor positions in third-person Chase. It is off by default, independent of
ghost poses and hidden in Clean. The trail is recorded history, not prediction.

### Jump Inspector navigation

The expanded POV-only inspector follows the replay clock, automatically selecting
the complete jump containing the playhead. Click or drag directly on the graph
to seek stored samples; hover previews the readout without seeking. Explicit graph
and A–B navigation preserves the selected preparation interval. Frame-step keys
remain synchronized. The desktop
panel is docked by default; drag the header to float it, or move it within
fullscreen above the transport. The dock icon restores the default position.
The content scrolls independently of the fixed header and Prev/Next/Loop footer.

### KZ movement timeline

For KZ and Bhop map names in local POV recordings, the decoder scans stored
movement samples cooperatively in the background. The movement lane provides
filterable jump, bhop, duck-hop, JumpBug and EdgeBug markers; selecting a
marker seeks to its recorded timestamp. Ordinary jumps and short ground
contacts are observed samples. Bug candidates are inferred from consecutive
recorded airborne/contact, velocity and input evidence, not engine ticks.
Exact matching plugin success receipts are identified separately; nearby damage
is displayed and success is not assumed. HLTV does not expose local usercmd
or ground contact and therefore does not receive these inferred markers.
The engine-side evidence distinction is informed by the
[EdgeBugStatsWithJumpBug plugin](https://github.com/xPaw/AMXX-Plugins/blob/master/plugins/EdgeBugStatsWithJumpBug.sma).
Jump Inspector represents simultaneous A+D with the two original colors in the
same time interval, while retaining the actual combined-input statistics.

### Static map measurements
Review → Map measurements → Measure map (in the free spectator camera) opens
a temporary compact picker. Click two surfaces for the 3D distance, horizontal
distance and signed height difference. In perpendicular mode click the first
point and then the target surface; the foot must land on finite static geometry
without another surface blocking it. The numbered anchors and line are projected
from actual BSP world coordinates as the camera moves. Drag still looks around;
Escape closes the tool before exiting free camera. Measurements are in GoldSrc
units, not meters, and omit moving brush entities, players and sky. Map revision
status is explicit. No per-frame picking or additional renderer is used.

### KZ distance, block and recorded technique
For a same-height jump, KZ JumpStats measures horizontal origin displacement
plus the 32-unit player hull (except ladder-specific methods). Crouched origins
are normalized by the 18-unit standing/crouched hull difference before checking
height. This matches the [HNS-JumpStats ready_jumps implementation](https://github.com/OpenHNS/HNS-JumpStats/blob/main/scripting/include/jumpstats/front/readyjumps.inc).
The Inspector uses uniquely matched server HUD receipts for the displayed KZ
distance and technique, with a matching block HUD packet when present. It
keeps center travel, graphs and calculated input/speed metrics separate.
Without a corroborated receipt, equal-height jumps are labeled estimated
(+32), while unequal or unknown landing heights show center travel only.
The Drewbie record contains eleven verified reports: block 248 LJ 251.913055
and block 250 DCJ 256.779266, with all eleven sampled estimates within 0.02 u.

### Photo Mode

Open a rendered 3D replay, then use the shutter icon beside the camera
controls (Shift+P). Playback pauses and the lens camera starts at the displayed
position, with its own position, pitch, yaw, roll, and FOV. Reopening Photo Mode
within the same loaded map restores the last photo pose, even after seeking or
resuming replay. Use Current View adopts the observer position and direction
without changing the lens or color grade. Camera, Lens, and
Grade controls are separate tabs; hide the panel without leaving the mode.
WASD/QE and drag move the camera, wheel changes its FOV, M toggles a thirds grid,
R levels the horizon, comma/period change roll, brackets change exposure, V
compares without optics, and Enter exports PNG. Escape returns to the unchanged
observer camera and recording time. Press Play to leave Photo Mode and resume.

Depth of field uses the same scene rendered at deterministic parallel lens
positions, with the focal plane aligned through overscan and compositing.
Round, triangular, square, hexagonal, star and heart apertures are available.
Focus distance is in GoldSrc units; pick a static map surface or focus the
selected player. The renderer integrates twelve samples when settings settle,
and forty-eight for PNG; while the camera is moving it displays a sharp draft.
This is a finite-sample artistic optical approximation, not an original CS
effect or a calibrated real camera. Fisheye, chromatic aberration, bloom,
exposure, contrast, saturation, warmth, tint, vignette and film grain are applied
only in Photo Mode. Grade contains the eleven color looks from GoldSrc Asset Studio
with an intensity slider; changing a look leaves the lens settings untouched.
Manual color edits switch the look to Custom. The lens, grade, FOV, grid,
selected tab and PNG resolution are saved locally in the browser, including
after a reload. Photo position and rotation are remembered for the currently
loaded map, not reused in a new recording. PNG contains the scene without replay UI or composition guides;
viewport or 2× resolution (up to 3840 × 2160) can be selected. Lens samples
never run in ordinary replay playback.

Tests: `node --test web/test-photo-optics.mjs`; the browser integration test
`web/test-photo-mode-browser.mjs` accepts REPLAY_URL, CHROMIUM,
REPLAY_PHOTO_DEM, REPLAY_PHOTO_BSP, REPLAY_PHOTO_WAD, and REPLAY_PHOTO_MANIFEST
(the public Dust II movement example and matching stock resources).

#### Camera animation

Photo Mode adds a **Path** tab and a collapsible **Camera** track below the
normal timeline. Scrub to a moment, compose a camera, then use Key all
(Shift+K) or add a key for just one parameter. Expand Camera for 21 separately
timed channels: X/Y/Z, pitch/yaw/roll, FOV; DOF, focus, aperture, aperture shape,
signed fisheye, chromatic aberration; exposure, contrast, saturation, warmth,
tint, bloom, vignette and grain. The Fit keys button zooms the main timeline to the authored interval. The Camera aggregate diamonds represent times
at which one or more channels have keys. Drag an aggregate key to retime all
keys at that time, or drag an individual diamond to retime just its channel.
The Path inspector edits the selected key's time, value and outgoing easing
(Smooth, Linear, Ease in, Ease out, Ease in out, Hold). **Smooth** is the
default for new continuous keys: monotone cubic Hermite interpolation with
shared tangents gives continuous velocity through interior points, no
overshoot, and gentle endpoints. Discrete switches and shapes hold until the
next key. Yaw/roll use the shortest angular path. Existing easing is retained.
Command/Ctrl-click multiple diamonds or Shift-click a range to change easing
on all selected continuous channels at once. On touch, enable Select multiple
keys and tap diamonds; the trash icon deletes the selection. Mixed easing is
reported explicitly. Numeric value/time edits remain per key or aggregate time.
The physical comma/period (Б/Ю) step through recorded frames in Photo Mode;
Shift+comma/period adjusts camera roll. Pointer scrubbing returns focus to the
viewport without capturing text entry. The current lens state samples the
same playhead as keys, including discrete DOF toggles.

The interpolation toolbar presents the six modes as miniature motion curves.
J/L moves to the previous/next key in the selected parameter (or all camera
keys on the aggregate row). Focus a diamond and use Left/Right to navigate;
Shift+Left/Right nudges its time by 100 ms. Right-click a diamond or empty track
for key actions, batch easing, selection and deletion; right-click the main
timeline for navigation, loop and camera actions. Shift+F10 opens the focused
key's context menu. The Path overflow button provides the same menu on touch.
Right-click the Photo Mode viewport without dragging for camera actions;
right-drag continues to look around.

**Show camera path** displays a world-space editor guide: the curve sampled
from the actual authored transform, key markers and camera frusta. **Inspect
camera path** lets the viewer fly independently while keeping every authored
key untouched; exit inspection to resume the path or export. The guide
deliberately draws through scene geometry and never enters exported pixels.
The motion-quality control defaults to Adaptive, which reduces aperture
samples during a slow interactive camera preview and restores them as
rendering allows. Sharp motion and Bokeh motion are explicit alternatives.
Paused previews and offline export keep their full-quality optics.

**Auto Key** is enabled by default when opening Path or expanding the Camera
lane (and when reopening a recording with authored keys). The red Auto button
beside Camera and the Path checkbox share the same state; an explicit choice
is remembered. Scrub, then edit Camera, Lens, or Grade settings, drag the view,
move with WASD/touch, or change FOV with the wheel. Only changed parameters
receive a key at the playhead; repeated edits replace that key and retain its
outgoing easing. Playback/scrubbing never writes keys. Disable Auto Key for
unrecorded photo composition; manual key controls still work.

Play camera previews the authored interval in Photo Mode, using fewer aperture
samples for interactive playback while preserving all parameters. Use path for
clip selects the interval and Camera keyframes source; MP4/WebM/GIF renders use
the same time-based interpolation and full photo optics. Move or adjust the
camera to edit the current composition without moving other keys; key the
changed parameter to commit it. The bounded paths are stored locally per
recording fingerprint, not uploaded with the demo, and survive exit/reopen.
A selected player can instead be captured with **First-person (recorded)**,
preserving the available viewmodel and replay FOV; animated lens/grade tracks
apply when Preview animation is enabled. Positional aperture DOF is not used
in first-person, as that would require replacing the recorded viewmodel camera.

Lens distortion uses a signed radial slider: −100 pincushion, 0 neutral,
+100 barrel/fisheye. Both directions remain monotonic and inside the image;
map focus picking uses the same coordinate map. The original source frames
are not altered.

Tests: `node --test web/test-photo-keyframes.mjs` and
`web/test-photo-keyframes-browser.mjs`, `web/test-photo-autokey-browser.mjs`,
`web/test-photo-controls-browser.mjs`, `web/test-photo-multikey-browser.mjs`,
`web/test-photo-context-browser.mjs` and `web/test-photo-guide-browser.mjs` (same Dust II fixtures; REPLAY_KEY_CASES
for renderer and mobile combinations).

#### Clip export: MP4, WebM and GIF

In Photo Mode open the **Clip** tab (G), select the start/end in playback-relative
seconds or reuse an A–B selection. The interval stays marked on the main timeline.
The **Telegram animation** preset produces a silent H.264 MP4; **Share video**
uses H.264 + AAC; **Compact video** uses WebM VP9 + Opus; **AV1 efficient** uses
WebM AV1 + Opus. Classic GIF is retained for image-only applications. These
are video files, not forced looping animations: the receiving application
controls replay behavior; looping the in-app preview is independent.
Video codec support is probed on the current browser and device; if a codec is
not available, choose another or use GIF.

Choose 10–60 FPS (GIF up to 30), long edge 480–3840 pixels (GIF up to 1920),
viewport/wide/vertical/square/classic aspect ratio, compression 1–50 Mbps
(variable target bitrate), optional 48 kHz stereo game audio at 96–256 kbps,
and ¼×/½×/1×/2× speed. Presets are editable. Video outputs are limited to
60 seconds, 3600 frames and 256 MiB; GIF to 30 seconds, 900 frames and 256 MiB.
The output estimate is a target, not a guaranteed file size. 4K and AV1 may
be slow on mobile devices. Unavailable encoders report a specific error.

Fixed camera preserves the authored pose; Follow player translates it with the
selected recorded actor; Follow player angle additionally orbits around the
recorded yaw, with adjustable spring inertia (Camera bounce). Anchor current view
before scrubbing to retain the composition. Lens and grade apply to all formats,
including 12-sample depth of field. No UI, guides, device microphone or separate
music tracks are embedded. Game audio is an offline stereo mix of recorded
sound events and available stock/local HD effects, spatialized from the clip
camera. Radio/announcement preferences apply; recorded pitch and speed change
together. Missing samples cannot be recovered and are reported.

Preview renders the exact file; enlarge it, replay/listen, or download without
re-rendering. Changing range, camera, effects or output settings invalidates it.
The decoder and renderer process one frame at a time; export does not modify
the replay clock. Progress and cancel stay in the inspector and header.
A separate worker encodes and muxes video using Mediabunny 1.66.8 (MPL-2.0),
native WebCodecs and, if required, its AAC encoder extension. GIF uses gifenc
1.0.3 (MIT). Vendored license notices and source links are included. Clip
settings persist locally; portrait mobile uses a dock below the viewport.

Tests: `node --test web/test-photo-gif.mjs`, `web/test-photo-gif-browser.mjs`,
`web/test-photo-clip-browser.mjs` (same Dust II fixtures; REPLAY_CLIP_SOUND_ROOT
for recorded stock effect files, REPLAY_CLIP_CASES for backend/codec cases).
