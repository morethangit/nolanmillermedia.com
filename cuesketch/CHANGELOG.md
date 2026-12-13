# Changelog

## Phase 2 — Sections, markers, persistence, backup (2026-12-13)

- **Projects**: every imported song is a project (the `Project` schema from the plan, `schema: 1`), stored in
  IndexedDB via Dexie and autosaved 0.4 s after each edit and whenever the app is hidden. The last project reopens
  on launch. Phase 1's "last song" carries over as a project.
- **Projects sheet** (tap the logo): search, open, new from a song, import a backup, and per project back up,
  duplicate or delete (audio is removed only when no other project uses it). Shows duration, counts, size, last
  edit and last backup.
- **Sections lane** above the waveform: colour per type (rekordbox-style defaults), auto-numbered names
  ("Chorus 2"), a faint tint behind the waveform, dashed style for unaccepted suggestions (ready for Phase 3).
  - **Split** at the playhead (S, or the Split button). The first split makes Intro | Verse; sections then always
    cover the whole song with no gaps.
  - Drag a boundary to move it (mouse: any boundary; touch: the edges of the selected section, which show grips).
  - Inspector: one-tap type chips, name, colour (hex shown), **Same look as** (link Chorus 2 → Chorus 1; it
    inherits intensity now and palette/themes in Phase 4), intensity 0–100, notes, go to start, loop it,
    merge, delete.
- **Markers lane** below the waveform: kinds hit / look change / cue / idea, with a label, optional length (shown
  as a range bar, like an MA3 range marker), colour and notes. ±10 ms / ±100 ms nudges. Labels are clipped
  with an ellipsis before the next marker.
  - **Tap-to-mark**: the big Mark button (fires on touch-down, not release) or M, while playing.
  - **Latency calibration** (Device → Tap timing → Calibrate): tap along to 20 clicks; the median offset is
    subtracted from every mark made while playing.
  - Previous/next marker: ⏮ ⏭ buttons or `[` `]`.
- **Undo/redo**: ⌘Z / ⇧⌘Z / Ctrl+Y and toolbar buttons. A whole drag, or typing in one field, is one step.
- **Backup**: `.cuesketch` bundles (zip of `project.json`, `audio/<sha256>.<ext>`, `peaks/<sha256>.bin`) and
  plan-only `.json`. On phones the file goes to the share sheet (Save to Files, AirDrop); on desktop it downloads.
  Import by drop or from the Projects sheet. If the project already exists, the app asks whether to replace it or
  keep both. Plan-only imports ask to re-link the audio and check its SHA-256 (with a warning and "use anyway"
  if it differs). Files from a newer schema are refused with a clear message.
- **Backup nudge**: the Song panel shows the last backup date, and the logo gets an orange dot when there are edits
  and no backup in the last day.
- Desktop: inspector is a right-hand column. Phone: inspector sits under the timeline; the transport has
  ⏮ ▶ ⏭, Split and a wide Mark button.
- Tests: section/marker operations, linking, migrations, bundle round-trip, calibration maths (Vitest);
  split/label/rename/drag/undo, tap-to-mark with compensation, prev/next, reload restores everything,
  full-backup round-trip into an empty browser, plan-only re-link, newer-schema refusal, 300 markers,
  phone editing (Playwright). Panning with 300 markers measured 16.6 ms per frame (60 fps).

### Deviations from the plan

- **Marker time stays authoritative.** The plan anchors markers to a section with an offset so they move with
  it. Here the audio never moves, so dragging a section edge must not shift the hits marked in it. Each marker
  still stores `sectionId` and `offset`, kept current on every edit, so exports and a future arrangement feature
  can use them.
- **Undo uses snapshots** of the (immutable) project rather than individual inverse commands. Same behaviour,
  much less code, and cheap at this document size.
- **Snapping** (beat / bar / section edge) moves to Phase 3 with the beat grid it depends on.
- **Library** (from the feature spec, not assigned to a phase) arrived here, because saving projects needs a way
  to open them.

## Phase 1 — Player and waveform (2026-12-13)

- **Import** by file picker or drag-and-drop anywhere: MP3, WAV, AIFF, M4A/AAC, FLAC (whatever the browser can decode;
  a clear message otherwise). Files are hashed (SHA-256) and stored byte-for-byte in OPFS under `audio/<sha256>.<ext>`.
- **Peaks cache**: min/max peaks (256 samples per pair) are computed once and cached in OPFS under `peaks/<sha256>.bin`.
  Re-opening the same audio skips the work.
- **AudioEngine** with the buffer backend: the single clock for the app. Handles play/pause/seek, native sample-accurate
  loop points and speed changes without drift, and pauses cleanly when iOS interrupts or backgrounds the audio
  context. It sets `navigator.audioSession.type = 'playback'` where available (iOS ring/silent switch). Playback
  only ever starts from a tap.
- **Timeline**: minimap with a viewport box, time ruler, waveform, hover time readout (desktop), and a playhead that
  follows playback (page-flip at 85%; pausing follow when you scroll by hand).
  - Desktop: click/drag to scrub, Shift-drag to select, Ctrl/⌘-scroll or trackpad pinch to zoom, horizontal scroll to pan.
  - Touch: tap to jump, drag to scroll, long-press + drag to select, pinch to zoom.
- **Loop**: A/B buttons set loop points at the playhead (works on phones); Loop toggles looping of the selection.
- **Speed** 50–100%, with a note that the buffer backend lowers pitch at slower speeds.
- **Keyboard**: Space, L, ←/→ (±5 s, Shift ±1 s), Home, +/−, 0 (fit), Esc (clear selection).
- The last song reopens on launch (paused). This is a stand-in until projects arrive in Phase 2.
- Device button now shows its label on phones (it was a bare dot).
- Tests: clock, peaks and viewport math (Vitest); import, play/pause, seek, zoom/pan, loop, speed, keyboard,
  reopen-from-cache, bad files and phone layout (Playwright, with a generated 6-minute WAV).

### Deviations from the plan

- **Custom canvas timeline instead of wavesurfer.js.** Every later phase stacks lanes (sections, markers, stems,
  intensity) that must share one zoom and scroll position and accept the same touch gestures. wavesurfer
  instances each own their own zoom/scroll and would need constant syncing; one canvas timeline driven by the
  `AudioEngine` clock does this directly and adds no dependency. It covers the plan's Regions/Timeline/Minimap/Hover
  needs (selection, ruler, minimap, hover readout).
- **OPFS asset storage pulled forward from Phase 2** because the peaks cache needs it. All OPFS writes go through a
  worker with sync access handles, the write path Safari supports.
- **Peaks are computed on the main thread.** It is a single pass over the samples (well under a second for a
  6-minute song), and moving the decoded audio to a worker would copy ~127 MB.
- Measured in the cloud container's headless Chromium: a 6-minute 44.1 kHz stereo WAV (63 MB) imports in about 0.9 s
  and reopens from storage in about 0.9 s.

## Phase 0 — Scaffold and install (2026-12-13)

- Vite 8 + React 19 + TypeScript (strict, `noUncheckedIndexedAccess`) app in `cuesketch/`.
- Web app manifest (standalone, 192/512 + maskable icons, 180 px apple-touch-icon, theme colour) and a Workbox
  service worker via `vite-plugin-pwa` that precaches the app shell. The app launches offline after the first visit.
- In-app **Install** sheet with per-platform steps: iPhone/iPad Share → Add to Home Screen, macOS Safari
  File → Add to Dock, and the native prompt in Chrome/Edge.
- **Device** sheet: offline readiness, installed vs tab, storage used/quota, persistent-storage status
  (`navigator.storage.persist()` is requested at launch), cross-origin isolation, dark/light theme.
- COOP/COEP headers in `vercel.json` (Vercel), `public/_headers` (Cloudflare Pages), and the Vite dev/preview servers.
- Empty app shell: top bar, placeholder lanes, bottom transport with a large Mark button, 44 px touch targets,
  safe-area insets.
- Tests: Vitest for platform detection; Playwright for manifest, isolation, offline relaunch, install
  sheets, phone layout, and Chrome's installability check.

### Deviations from the plan

- **Lighthouse PWA checks**: Lighthouse 12 removed its PWA category, so it can't be the gate. In its place the
  e2e suite runs Chrome's own installability check (`Page.getInstallabilityErrors`, the check behind the install
  button) and an offline relaunch.
- **WebKit e2e**: the cloud dev container has only Chromium. The WebKit project runs where it is installed:
  `npx playwright install webkit && PW_WEBKIT=1 npm run e2e`.
- **Zustand** is not added yet. Phase 0 has no project state; the device status uses a small
  `useSyncExternalStore` store. Zustand arrives with the project store.
- **Location**: the app lives in `cuesketch/` inside the nolanmillermedia.com repo. It deploys as a separate
  Vercel project whose Root Directory is `cuesketch`. The portfolio site's `.vercelignore` excludes the folder.
