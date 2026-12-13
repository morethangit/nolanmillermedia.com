# Changelog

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
