# Replay Lab interface principles

**Cinema first. Evidence on demand.** The primary object is the recording, not
the controls. The viewer should remain approachable as analysis capabilities grow.

## Modes and semantics

- **Match:** watch and navigate. Only routine playback, time, player/camera,
  scoreboard and frequently used view toggles belong in the permanent toolbar.
- **Review:** inspect a recorded episode. Pin the few frequent analytic aids,
  with the rest reachable in a task-oriented group. A/B repeat is a playback
  operation, not a graphics setting.
- **Clean:** unobstructed capture/viewing. It changes presentation, not playback
  time, player identity, recorded world state or audio.

One recording, one playhead, one timeline and one source of truth for each
control. Profiles must not fork data or create independent versions of the demo.

## Placement

| Intent | Home |
| --- | --- |
| Watch, seek, select player or camera | Transport / Watch |
| Show or hide visual information | Layers |
| Inspect an episode, aim, movement or viewmodel | Review |
| Configure rendering, audio or resources | Settings |
| Inspect raw protocol or experimental reconstruction | Settings / Advanced |

Use progressive disclosure, direct manipulation, recognizable controls,
keyboard and touch parity, clear feedback, reversible changes, and responsive
composition. New features should not automatically earn permanent toolbar
space. A control's availability should follow the recording, camera and
evidence, not arbitrary UI modes.

## Evidence contract

- **Recorded:** native receipts, fields or sample timestamps with provenance.
- **Derived:** computed from recorded observations, with units and sampling.
- **Estimated:** inferred/reconstructed when evidence is incomplete; visibly
  distinct from recorded state.
- **Unavailable:** no defensible measurement; never substitute zero or a guess.

POV and HLTV have different evidence. Missing entities outside a POV's PVS are
not proof that no player existed. Raw input, server hit registration and actual
audibility must not be inferred as facts. All analysis is offline replay
presentation; no injection, live-game input, gameplay modification or verdicts.

## Implemented offline analysis tools

| Tool | Purpose and evidence | Home |
| --- | --- | --- |
| A/B repeat | Repeat selected decoder-clock interval at chosen speed | Review / Repeat |
| Bookmarks | Save a timestamp, player and note locally; export a local JSON or Markdown report | Review / Moments |
| Find match events | Search recorded kills, headshots, objectives and fire receipts; derive multi-kills and receipt bursts, seek or set A–B | Review / Find match events |
| Aim reference | Compare two pinned stored angle samples from the same actor and source; no continuity or input claim | Review / Aim |
| Aim telemetry | Angular speed and successive recorded angle samples; HLTV is not raw input | Review / Aim |
| Visibility history | Approximate map line-of-sight and time between visibility, aim and shot receipts; not proof of perception | Review / Visibility |
| Historical poses | Earlier recorded player poses and path; break on gaps or identity changes | Review / Historical poses & hitboxes |
| Hitboxes | MDL hitbox geometry at available reconstructed poses; not server hit registration | Review / Historical poses & hitboxes |
| Sound evidence | Recorded spatial receipts with filters; attenuation estimates separately labeled | Review / Sound |
| Movement telemetry | Derived speed, direction and movement changes; exact POV input only where recorded | Review / Movement |

The fullscreen right-click wheel has fixed muscle-memory sectors: Play/Pause,
Camera, Next kill, Speed, X-ray, Review, Previous kill and Layers. The hub
opens the conventional hierarchical menu. Shift+F10 / Menu opens the ordinary
menu by keyboard, short screens fall back to a compact list, Escape closes
the menu before leaving fullscreen, and free-camera left-drag remains intact. A stationary single-finger hold in fullscreen opens the ordinary menu; drag, multitouch and free-camera gestures do not. Review uses one open disclosure at a time; Find events and bookmarks remain close to the top.

Movement FOG scores consecutive **stored ground samples before the last takeoff**, not engine ticks, and holds the result for up to ten replay seconds or until another takeoff. Green 0–1, yellow 2–3, red 4+; contact lasting over ten seconds displays 10+. A plausible hop between two airborne samples is marked ~0 (estimated), not a proven zero engine-frame landing. An incomplete count is marked ≥; uncertain low counts are neutral.
The panel shows observed contact duration, horizontal/vertical velocity, speed delta,
takeoff context and observed Jump/Duck action intervals when available.
HLTV speed derives from contiguous entity positions; ground counts/actions are
unavailable. The last ground-to-air transition is not always a jump (e.g.
walking off a ledge). Historical poses use stored path points and at most
four locally reconstructed MDL wireframes. The visibility tool explicitly
samples a three-second interval against checksum-matched static BSP geometry;
doors, smoke, flash, actual perception and target-hit registration are out of
scope.

Bookmarks store notes locally using public example ID or a bounded local file
fingerprint (sampled portions, not a full integrity checksum). Only known
public examples can produce a shareable replay link; local DEMs never upload.

Touch-screen replay automatically enters fullscreen on landscape orientation and returns to the normal player on portrait, but never overrides a manually owned fullscreen session or reopens after a manual exit in the same orientation. Prefer the actual Screen Orientation event, try native fullscreen when permitted, and use the existing immersive viewport otherwise. The Display opt-out is persisted. Desktop window resizing and a mobile keyboard are not orientation changes.

Visible active playback requests the standard Screen Wake Lock API. Settings / Display can disable it; pause, end, hidden tab and decoder error release it. Device power-saving policy can deny or release a lock, and the player does not continuously retry or emulate video.

Favor qualitative review and repeatable observations over automatic cheat
verdicts. No false precision. Retain the original recording and make all
presentation modifications optional.

## Acceptance checks

New controls must work with playback and pause, seek/rewind, new demo load,
mobile portrait/landscape, fullscreen idle hiding, and keyboard focus.
Test on real HLTV and POV where relevant. Expensive analysis must remain off
until requested; don't start permanent render loops for hidden tooling.

### Jump Inspector
The landing card is opt-in in Review and uses the existing telemetry dock;
expanded inspection uses a sheet, never another toolbar control. It pauses
for explicit navigation; frame/strafe clicks seek to recorded times and A–B
repeat uses the original clock. Gain sync and input-direction agreement are
distinct measurements. Recorded local POV velocity and usercmd view angles
are the sources, not raw input or simulated physics. KZ distance uses a uniquely matched JumpStats HUD or a labeled same-height
center displacement + 32-unit hull estimate. Unequal or unknown landings
retain center travel; reported block gaps remain separate. FOG counts
stored samples, and incomplete contacts are marked. HLTV/remote POV ground and input metrics remain unavailable.

### Idle and performance diagnostics

Playback is demand-driven. A stable paused viewport has no ongoing frame
requests or draws; manual seeks, camera movement, resize, visual controls
and asset completion wake only the necessary work. Hidden documents suspend
render/frame scheduling and audio, retain the playback clock, and resume
the previous play intent on return. An explicit FPS limit applies to both
2D and 3D without slowing replay time.

Settings → Display → Performance diagnostics is optional and off by default.
It shows completed draw cadence (not hardware refresh), recent interval
statistics, elapsed CPU work, actual backend/thread and viewport dimensions.
The report does not pretend GPU execution time is measured; memory is
browser-provided approximate main JS heap only, and DEM input size is exact
file size rather than GPU memory. The WebGPU adapter label is explicitly a
capability probe. Metrics update on application events, then once when the
viewport becomes idle, not from a permanent timer. Clean hides the panel.
