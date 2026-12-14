# Song lighting ideation app — build plan

Dec 13, 2026 · @Nolan Miller

## Instructions to the code agent

Build a local-first, installable PWA for planning lighting looks against a song. It runs entirely in the browser: no backend, no accounts, no paid APIs, and audio never leaves the device. Working name: **CueSketch** (rename freely).

- Work phase by phase (see Build phases). Stop at each phase's acceptance criteria, demo it, and wait for review before starting the next.
- TypeScript strict mode. No server code, no database server, no analytics, no third-party calls at runtime except fetching static model files the user opts into.
- Every automatic result (BPM, beats, sections, stems) is a suggestion the user can edit or reject.
- Test on desktop Chrome, desktop Safari, and an iPhone installed to the Home Screen at the end of every phase.
- Keep `PLAN.md` (this doc) and a `CHANGELOG.md` in the repo; note any deviation from the plan and why.
- Ask before adding any dependency over 500 KB gzipped, except the optional stem-separation model.

## Product goal and core flow

One song in, one lighting idea map out: a timeline of sections and markers, each carrying a color palette, mood themes, intensity, and notes. The user is a lighting director prepping worship and concert songs before programming on a grandMA2/MA3. This is an ideation tool; driving DMX or fixtures is a non-goal.

1. Import a song file, or a set of stems (vocals, drums, bass, keys, and so on).
2. The app analyzes it locally: BPM, beat grid, energy curve, suggested section boundaries.
3. Scrub, loop, and solo or mute stems to hear specific parts.
4. Label sections (Intro, Verse, Chorus, Bridge…) and drop markers on hits and moments.
5. Assign each section a palette, mood themes, an intensity level, and notes.
6. Review the whole song as a "look strip" (color timeline) and an intensity graph during playback. (The stage preview was cut on Dec 14 2026 in favour of the intensity graph and the looks sheet.)
7. Export a project file to move between devices, plus a cue sheet and marker files for the booth.

## Prior art and what we borrow

No existing tool combines song structure, stems, and color/mood planning in a free, local app; each product below solves one piece. The design takes the strongest idea from each.

| Product | What it does | What CueSketch borrows |
| --- | --- | --- |
| [rekordbox Phrase Analysis](https://rekordbox.com/en/feature/djing/) | Auto-detects phrases (Intro, Up, Down, Chorus, Bridge, Verse, Outro), shows them as colored bands under the waveform, lets the user edit them; its Lighting mode picks shows by phrase | A color-coded section lane under the waveform; auto-detect first, then fast manual correction |
| [SoundSwitch](https://serato.com/latest/blog/20116/try-soundswitch-1-0) | DAW-style edit mode where each fixture gets its own lane; scripted shows per track, with "Autoloops" as a fallback for unscripted songs | Stacked lanes (sections, markers, intensity, color); a default look per section type that unedited sections fall back to |
| [MultiTracks Playback](https://helpcenter.multitracks.com/en/articles/4377847-how-to-add-edit-midi-cues-in-playback) | Song sections plus MIDI cues for lights and lyrics; cues are attached to sections and travel with them when the arrangement changes | Markers anchored to a section with an offset, so they survive rearranging; MIDI export of cues |
| [Moises](https://moises.ai/blog/latest/moises-features/) | Stem separation with beat, key, and chord detection; free tier is capped | Stem mixer with solo/mute/gain per stem; showing key and bars next to the timeline |
| [grandMA3 timecode markers](https://help.malighting.com/grandMA3/2.5/HTML/timecode_markers.html) | Labeled markers with optional range and "appearance" color in the timecode show; jump to previous/next marker | Same marker model (name, range, color, note) and prev/next jump, so planning maps cleanly onto the desk |
| [DJ.Studio phrase detection](https://dj.studio/blog/dj-studio-phrase-detection) | Builds sections on top of the beat grid and bar boundaries, typically 8 or 16 bars | Snap sections and markers to bars and beats |
| [All-In-One analyzer (allin1)](https://github.com/mir-aidj/all-in-one) | Open-source model returning BPM, beats, downbeats, and labeled segments (intro, verse, chorus, bridge, outro) | Optional import of its JSON for higher-quality auto sections |
| [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui) | Free, MIT-licensed desktop stem separator for Windows, macOS, Linux | The recommended free way to make stems outside the app |

One lesson recurs in DJ forums: automatic phrase labels are often wrong and need editing, so the editing tools matter more than the detector.

## Hosting, cost, and PWA on iPhone

Ship the app as static files on a free static host; all compute and storage stay on the device, so hosting costs $0 and nothing private is uploaded. Pure `localhost` works on the desktop but cannot be installed on an iPhone, because the phone cannot reach the computer's localhost and service workers need HTTPS everywhere else.

| Option | How | When to use |
| --- | --- | --- |
| A. Free static host (recommended) | `vite build` to Vercel (free tier, already in use), Cloudflare Pages, or GitHub Pages | Default: one URL that installs on iPhone and desktop |
| B. Local only | `npm run preview` on the computer | Desktop-only sessions, offline development |
| C. LAN with HTTPS | Serve on the local network with a `mkcert` certificate trusted on the phone | Only if publishing a URL is unwanted |

PWA requirements:

- Web app manifest (`display: standalone`, icons incl. 180px apple-touch-icon, theme color) and a Workbox service worker via `vite-plugin-pwa` that precaches the app shell so it launches offline.
- Since iOS 26, any site added to the Home Screen opens as a web app by default ([MacRumors](https://www.macrumors.com/guide/ios-26-safari-features/)). Include an in-app "Install" help sheet with the Share → Add to Home Screen steps.
- The Home Screen app gets its own storage container, separate from Safari ([web.dev](https://web.dev/articles/storage-for-the-web)). Projects saved in Safari won't appear in the installed app, so export/import is the bridge between them and between devices.
- Safari's 7-day storage cap does not apply the same way to Home Screen apps, whose clock resets with use ([The Register](https://www.theregister.com/2020/03/26/apple_relax_were_not_totally/)). Still call `navigator.storage.persist()`, show storage usage, and nag for a backup export after edits.
- Cross-origin isolation (COOP/COEP headers) is needed for threaded WASM in Phase 8. Set it in `vercel.json` or Cloudflare `_headers`; GitHub Pages can't set headers, so it would need the `coi-serviceworker` shim.

## Tech stack and architecture

A Vite + React + TypeScript single-page app with one custom Web Audio engine as the source of truth for time; everything heavy runs in Web Workers.

| Layer | Choice | Notes |
| --- | --- | --- |
| App | Vite, React, TypeScript, Zustand for state | Undo/redo via a command stack on the store |
| PWA | `vite-plugin-pwa` (Workbox) | Precache app shell; runtime-cache optional model files |
| Audio playback | Custom `AudioEngine` on Web Audio API | Owns the clock, transport, loop, per-stem gain/mute/solo |
| Waveform + regions | [wavesurfer.js v7](https://wavesurfer.xyz/docs/plugins/regions/) with Regions, Timeline, Minimap, Hover plugins, fed precomputed peaks | Display only; cursor driven by `AudioEngine` time |
| Analysis | [essentia.js](https://mtg.github.io/essentia.js/docs) (WASM) in a worker | BPM, beats, key, energy |
| Stem separation (optional) | `onnxruntime-web` on WebGPU with an HTDemucs ONNX export ([demucs-web](https://github.com/timcsy/demucs-web)) in a worker | Desktop first; see Stems |
| Storage | IndexedDB via Dexie (project JSON), OPFS (audio blobs, peaks, model cache) | Content-addressed by SHA-256 |
| Color | `culori` (color math, harmonies), `node-vibrant` (palette from image) |  |
| Files | `fflate` (zip bundle), `@tonejs/midi` (MIDI export) |  |
| Tests | Vitest (logic), Playwright with WebKit + Chromium (UI) | WebKit run stands in for Safari |

Two playback backends sit behind one `AudioEngine` interface:

- **BufferBackend** (desktop): decode each stem to an `AudioBuffer`, start all `AudioBufferSourceNode`s at the same context time. Sample-accurate sync.
- **MediaBackend** (iPhone fallback): one `HTMLAudioElement` per stem through `MediaElementAudioSourceNode`, re-syncing any element that drifts more than 30 ms. Uses far less memory, since a decoded 4-minute stereo stem is roughly 85 MB of float data.

&#91;embedded content: App architecture · no backend\]

The host only serves code; audio, analysis, and projects live in on-device storage and leave only through user-initiated exports.

## Data model and project file

A project is one JSON document plus content-addressed audio assets; times are seconds as floats, and markers inside a section store an offset so they move with it.

```ts
type Project = {
  schema: 1; id: string; title: string; artist?: string;
  createdAt: string; updatedAt: string;
  timeSignature: [number, number];      // default [4, 4]
  downbeatOffset: number;               // seconds to beat 1 of bar 1
  audio: { mix?: AssetRef; stems: Stem[] };
  analysis?: Analysis;
  sections: Section[]; markers: Marker[];
  palettes: Palette[]; themes: Theme[];
  notes?: string;
};
type AssetRef = { sha256: string; name: string; mime: string;
  durationSec: number; sampleRate: number; bytes: number };
type Stem = { id: string; kind: 'vocals'|'drums'|'bass'|'keys'|'guitar'|'other'|'click'|'custom';
  label: string; asset: AssetRef; gainDb: number; muted: boolean; solo: boolean;
  color: string; source: 'upload'|'in-app'|'external' };
type Analysis = { engine: string; bpm: number; bpmConfidence: number; key?: string;
  beats: number[]; downbeats?: number[];
  energy: { hopSec: number; values: number[] };
  stemEnergy?: Record<string, number[]>; suggestedSections?: Section[] };
type Section = { id: string; label: 'intro'|'verse'|'pre'|'chorus'|'post'|'bridge'|'build'|'drop'|'breakdown'|'instrumental'|'tag'|'outro'|'custom';
  name?: string; start: number; end: number; color: string;
  paletteId?: string; themeIds: string[]; intensity: number; // 0-100
  linkedTo?: string;   // Chorus 2 inherits Chorus 1's look
  note?: string; accepted: boolean };
type Marker = { id: string; time: number; sectionId?: string; offset?: number;
  kind: 'hit'|'change'|'cue'|'fx'|'idea'; label: string; duration?: number; // 'fx' = an effect span (start + duration), added Dec 14 2026
  color?: string; paletteId?: string; stemId?: string; note?: string };
type Palette = { id: string; name: string; source: 'manual'|'image'|'preset';
  colors: { hex: string; role?: 'primary'|'accent'|'back'|'front'|'audience'; name?: string }[] };
type Theme = { id: string; name: string; tags: string[];
  motion?: 'still'|'slow'|'pulse'|'chase'|'strobe'; description?: string };
```

File formats:

- **`.cuesketch` bundle** — a zip holding `project.json`, `audio/<sha256>.<ext>` for the mix and every stem, and `peaks/`. Full backup; moves between iPhone and desktop through Files, AirDrop, or a drive.
- **`project.json` only** — small; on import the app asks the user to re-link audio and matches it by SHA-256.
- Every file carries `schema`; imports run migrations forward and refuse newer schemas with a clear message.

## Feature spec

The core is a scrub-and-mark timeline; palettes and themes attach to sections and markers rather than living in a separate screen.

**Player and scrubbing**

- Import MP3, WAV, AIFF, M4A/AAC, FLAC by drag-and-drop or file picker; compute peaks once and cache them.
- Play/pause, click or drag on waveform or minimap to scrub, pinch or Ctrl+scroll to zoom, loop a selection or a section.
- Playback speed 50–100% for marking fast passages (pitch-preserved on the media backend; note if not on the buffer backend).
- Snap modes: off, beat, bar, section edge. Hold Alt (or a toggle on mobile) to bypass snapping.

**Sections lane**

- Colored ranges with labels; default color per label type, like rekordbox.
- Split at playhead, merge, drag edges, retype label. Suggested sections show dashed until accepted.
- "Link" a repeat (Chorus 2 → Chorus 1) so it inherits palette, themes, and intensity until overridden.

**Markers lane**

- Kinds: hit (one-shot moment), change (look change), cue (a planned console cue), idea (loose note). Optional duration like an MA3 range marker.
- **Tap-to-mark while playing**: a big Mark button on mobile, `M` on desktop, with an input-latency offset the user calibrates by tapping along to a click.
- Prev/next marker jump; markers can be tied to a stem ("snare hit") for filtering.

**Palettes and themes**

- Palette library with presets and user palettes of 2–6 colors, each color optionally tagged with a role (front, back, accent, audience).
- Builder: color wheel plus harmony generators (complementary, analogous, triadic, split) via `culori`.
- Extract a palette from an image (album art, moodboard photo, set design render) via `node-vibrant`.
- Themes are mood/motion tags (warm, cold, intimate, huge, chaotic, still, pulse, chase, strobe) with free-text descriptions.

**Intensity and energy**

- An intensity lane where the user sets 0–100 per section, drawn over the analyzed energy curve so the plan can be checked against the music's actual build.

**Review views**

- **Look strip**: the whole song as a horizontal color band of section palettes, for seeing the show's arc at a glance.
- ~~Stage preview~~ (cut Dec 14 2026 at the owner's request). In its place: an **intensity graph** of the whole song in the side panel, with the current section's stage colours by role (back wash, front wash, beams, audience) and feel, and a **Looks** page in the export sheets.

**Library**

- Project list with search, song key/BPM, last edited, storage size; duplicate a project to try an alternate design.

## Stems

Uploading stems made elsewhere is the default path and ships first; in-app separation is an optional desktop feature built last.

**Path A — upload your own stems (Phase 5)**

- Multi-file drop; guess each stem's kind from its filename (`vocals`, `drums`, `bass`, `keys`, `gtr`, `click`…) and let the user fix it.
- Validate that lengths match within 50 ms and sample rates agree; offer to pad or trim, and warn otherwise.
- If no full mix is supplied, the mix is the sum of stems.
- Free sources to point users to in an in-app help sheet:
  - [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui): free, open-source desktop app (Windows, macOS, Linux) running Demucs and other models locally.
  - [Moises](https://apps.apple.com/us/app/id1515796612) free plan: limited separations per month, short file length cap.
  - MultiTracks or Loop Community stems already licensed for the church's songs.

**Mixer UI**

- Per-stem lane with mini waveform, color, mute, solo, gain; solo-in-place keeps markers visible.
- "Listen for" presets: solo drums to mark hits, solo vocals to mark phrase entries.
- Per-stem energy curves (from analysis) can auto-suggest hit markers on drum onsets.

**Path B — in-browser separation (Phase 8, optional)**

- Run HTDemucs 4-stem (drums, bass, other, vocals) through `onnxruntime-web` on WebGPU in a worker, using the [demucs-web](https://github.com/timcsy/demucs-web) package or the [demucs-onnx](https://stemsplit.github.io/demucs-onnx/browser/) browser examples.
- The model download is about 170 MB; fetch only on explicit opt-in, cache in OPFS, show progress, and allow cancel.
- WebGPU ships in Safari 26 on macOS, iOS, and iPadOS ([web.dev](https://web.dev/blog/webgpu-supported-major-browsers)), but phone memory is the limit. Enable on desktop by default; on iPhone, gate behind a warning and a device check, and fall back to WASM (much slower) when WebGPU is missing.
- Process in chunks with overlap, write each stem to OPFS as it completes, and keep the UI responsive.

## Auto-analysis

Analysis runs once per import in a worker with essentia.js and produces suggestions only; the user confirms the beat grid and labels sections.

- **BPM and beats**: `RhythmExtractor2013` (multifeature) for tempo, confidence, and beat times. Offer half- and double-time alternatives, since worship ballads often read at double tempo.
- **Downbeat and bars**: the user taps "this is beat 1" once; bars derive from the beat list plus the time signature (4/4, 3/4, 6/8). Manual tap-tempo grid if detection fails.
- **Key**: `KeyExtractor`, shown next to BPM.
- **Energy**: RMS loudness at about 10 values per second for the mix and each stem; drawn under the intensity lane.
- **Suggested sections**: novelty-based boundaries from a self-similarity matrix of chroma and MFCC features, snapped to the nearest bar, left unlabeled for the user to name. Repeated blocks get the same suggested color so choruses visibly match.
- **Higher-quality option**: import a JSON file from the open-source [allin1](https://github.com/mir-aidj/all-in-one) analyzer run on a computer. It returns beats, downbeats, and labeled segments (intro, verse, chorus, bridge, inst, solo, outro); map those onto `Section` with `accepted: false`.
- Target: a 5-minute song analyzes in under 15 seconds on a recent laptop; show progress and allow cancel.

## UI layout for mobile and desktop

One responsive layout: stacked timeline lanes in the middle, transport always in reach, and an inspector for whatever is selected.

**Desktop and iPad landscape**

- Top bar: project name, transport, time and bar:beat readout, BPM, key, snap mode, export.
- Center, top to bottom: minimap, sections lane, mix waveform, stem lanes (collapsible), markers lane, intensity/energy lane, look strip.
- Right inspector panel: label, palette picker, themes, intensity slider, notes for the selected section or marker.
- Left drawer: project library and palette library.
- Keyboard: Space play/pause, `M` marker, `S` split section at playhead, `[` / `]` previous/next marker, `L` loop selection, `1`–`9` apply palette to selection, Cmd/Ctrl+Z undo.

**iPhone portrait**

- Transport bar pinned to the bottom for thumb reach, with a large Mark button.
- Timeline scrolls horizontally with pinch zoom; lanes show sections, waveform, markers by default, stems behind a toggle.
- Inspector and mixer open as bottom sheets.

**General**

- Dark theme by default for booth use; a light theme option.
- Touch targets at least 44 px; respect safe-area insets in standalone mode.
- Colors in palettes always show their hex and an optional name, never color alone, for accessibility.

## Exports for the booth

Beyond the backup bundle, exports turn the plan into something usable at a programming session; all are generated client-side and saved with the share sheet or a download.

| Export | Contents | Use |
| --- | --- | --- |
| `.cuesketch` bundle | Project JSON, audio, peaks | Backup; move between iPhone and computer |
| `project.json` | Plan only, audio by hash | Small file for versioning or sharing the plan |
| Cue sheet (print view / PDF via the browser) | Section, start time, bar, palette swatches with hex, themes, intensity, notes, markers | Paper or tablet reference while programming the desk |
| CSV | One row per section and marker | Spreadsheets; typing markers into an MA3 timecode show |
| Audacity label track (`.txt`) | Tab-separated start, end, label | Open alongside the audio in Audacity |
| Standard MIDI file | Tempo map, marker meta events, and one note per marker on a chosen channel | DAWs; candidate for MultiTracks Playback MIDI cues (mapping to verify) |
| Palette files | JSON and a PNG swatch card per palette | Reference; sharing looks with the team |

> **Changes since this plan (requested during the build; details in CHANGELOG.md):** a project now holds several
> songs (schema 2: `songs[]` plus shared palettes, themes and marker layers); markers can sit on named, coloured
> layers; and projects can be saved to one linked `.cuesketch` file (Save, Save as, Save to folder, Open recent) in
> desktop Chrome and Edge, with share/download under a stable name elsewhere.

## Build phases

Nine phases, each ending in a demo on desktop and an installed iPhone; backup export lands in Phase 2 because a local-first app with no backup can lose work.

0. **Scaffold and install.** Vite + React + TS, manifest, service worker, deploy to the free static host, COOP/COEP headers configured.
   - Done when: installs to the iPhone Home Screen and launches offline; installs on desktop Chrome; Lighthouse PWA checks pass.
1. **Player and waveform.** Import, decode, peaks cache, `AudioEngine` (buffer backend), scrub, zoom, minimap, loop, speed.
   - Done when: a 6-minute WAV loads, scrubs, and loops smoothly on desktop and an iPhone 13 or newer; playback starts only from a user tap (iOS rule).
2. **Sections, markers, persistence, backup.** Lanes, editing, tap-to-mark with latency calibration, undo/redo, IndexedDB + OPFS autosave, `.cuesketch` export/import.
   - Done when: reload restores everything; a bundle exported on iPhone imports on desktop intact; 300 markers stay responsive.
3. **Analysis.** essentia.js worker, beat grid and snapping, downbeat tap, key, energy lane, suggested sections, allin1 JSON import.
   - Done when: BPM is within ±1 (or an offered half/double alternative) on a 10-song test set that includes two slow worship ballads and one 6/8 song.
4. **Palettes, themes, review views.** Palette library and builder, image extraction, themes, intensity lane, look strip, intensity graph (replaced the stage preview).
   - Done when: a full song can be planned end to end and the look strip and intensity graph follow playback.
5. **Stems.** Multi-file stem import, mixer, media backend for iPhone, per-stem energy and suggested hits. *(Built Dec 14 2026, with Phases 7 and 8; see CHANGELOG.)*
   - Done when: 5 stems stay in sync within 20 ms over a full song on desktop and within 40 ms on iPhone, without the app being killed for memory.
6. **Programming sheets and booth exports** (redesigned Dec 14 2026 and brought forward ahead of Phase 5 at the owner's request).
   - **Desk map**, saved with the project and shared by its songs: the console; the main cue list (executor, first cue, step, default fade); and for each marker type and each marker layer a role (cue in the main list, executor, operator call, note only, or leave out), executor number, action (Go, Flash, Temp, Toggle, On/Off…), fade and a description of what it does. Layers inherit their type's settings until changed.
   - **Cues from the plan**: each section is a cue in the main list (1, 2, 3… or any start and step), look-change markers become point cues (2.1, 2.2), linked repeats say which cue they copy, a section can override its fade.
   - **Sheets** (print or Save as PDF, A4 or Letter, landscape or portrait), each part optional: Overview (intensity graph and look strip), Looks (overall feel, then each section's feel and stage colours by role), Cue sheet (choosable, reorderable columns with presets for programming, operating/busking and timecode), Executors (one line per executor: what it does and every time it fires), Palette cards. A set list cover page when the whole project is printed.
   - **Files**: CSV and copy-as-table of the cue sheet, Audacity labels, a MIDI file (a marker per cue, a note per executor), timecode at 24/25/30 fps from a start time, each song on its own hour.
   - Not done: grandMA-native show files (no public import format to target safely); timecode at 29.97 drop-frame.
   - Done when: a programmer can build a song's cues and executors from the printed sheets without opening CueSketch, and the Audacity label file and MIDI file open in Audacity and a DAW with markers at the right times.
7. **UI rehaul** (added at the owner's request, Dec 13 2026). A full design pass now that every main feature exists: a consistent visual system (type scale, spacing, colour, icons), a clearer layout for the timeline, inspector, sheets and top bar on desktop, tablet and phone, fewer and better-grouped controls, keyboard and screen-reader access, and first-run guidance. The owner's specific pain points get collected at the start of the phase and drive it; no change to the data model or project files.
   - First pass built Dec 14 2026 from the agent's own review (icons, top-bar song tools, one-row toolbar, shortcuts sheet, first-run steps and checklist); the owner's pain points drive the next pass.
   - Second pass Dec 14 2026 from the owner's notes: stem lanes taller and tap-to-toggle; full mix and stems either/or; tap a marker row to mark on it; Space never marks; intensity as a start and end point per section (ramps); palettes moved off sections into their own lane (one stretch for the whole song, split where it changes); a more compact inspector; per-hit desk settings; hits default to Go; autosave to the project's file. **Deviation:** this pass changes the data model after all (sections gain `intensityEnd`; palettes move from `Section.paletteId` to `SongDoc.looks`, migrated automatically on open; markers gain `desk` overrides). Older files open unchanged and are upgraded in memory.
   - Done when: the owner signs off on the new look on desktop and an installed iPhone; planning a full song takes fewer taps than before on the same test song; every earlier phase's tests still pass.
8. **In-browser stem separation (optional).** Opt-in model download, WebGPU worker, chunked processing, OPFS caching. *(Built Dec 14 2026: `onnxruntime-web` lazy-loaded under the separation exemption, from jsDelivr pinned to the exact version, with a self-hosted copy as fallback to keep hosting traffic down; WASM fallback; finished stems are held in memory as 16-bit and saved at the end rather than per chunk.)*
   - Done when: a 4-minute song separates on a recent Mac in a few minutes with the UI still responsive, and the feature is hidden or warned on unsupported devices.

## Risks and open questions

The biggest risk is iPhone memory and audio behavior with several stems, so Phases 1 and 5 must be tested on a real phone, not a simulator.

**Risks**

- iPhone memory: decoded stems are large; keep the media backend ready and measure early.
- iOS audio rules: playback must start from a tap; the ring/silent switch can mute Web Audio (test `navigator.audioSession.type = 'playback'` where available); audio stops when the installed app is backgrounded.
- Storage loss: browser storage can be cleared by the user or the OS; backup exports and a visible "last backup" date are the mitigation.
- Auto-analysis accuracy: slow, rubato, or live-recorded songs will mis-detect; manual grid and labels must always be quick.
- Copyrighted audio stays on the device; no feature should upload or share audio files publicly.

**Open questions**

- [ ] Final app name.
- [ ] Plan per section only, or also per fixture group (wash, spot, beam, strobe, audience) as extra lanes like SoundSwitch?
- [ ] Is there a practical way to get markers into an MA3 timecode show (XML import or a Lua plugin), or is the CSV + cue sheet enough?
- [ ] Should the MIDI export target MultiTracks Playback's cue format specifically?
- [ ] Is a setlist view (several songs in service order) wanted later?

## Sources

- [rekordbox DJ features](https://rekordbox.com/en/feature/djing/) and [phrase analysis guide](https://thediscdjstore.com/blog/phrase-analysis.html)
- [SoundSwitch 1.0 announcement](https://serato.com/latest/blog/20116/try-soundswitch-1-0) and [Autoloops explained](https://inmusicsupport.freshdesk.com/en/support/solutions/articles/69000847100-autoloops-explained)
- [MultiTracks Playback MIDI cues](https://helpcenter.multitracks.com/en/articles/4377847-how-to-add-edit-midi-cues-in-playback)
- [Moises features](https://moises.ai/blog/latest/moises-features/) and [App Store listing](https://apps.apple.com/us/app/id1515796612)
- [grandMA3 timecode markers](https://help.malighting.com/grandMA3/2.5/HTML/timecode_markers.html)
- [DJ.Studio phrase detection](https://dj.studio/blog/dj-studio-phrase-detection)
- [All-In-One Music Structure Analyzer](https://github.com/mir-aidj/all-in-one)
- [Ultimate Vocal Remover GUI](https://github.com/Anjok07/ultimatevocalremovergui)
- [demucs-web](https://github.com/timcsy/demucs-web), [demucs-onnx browser guide](https://stemsplit.github.io/demucs-onnx/browser/), [demucs-js](https://github.com/bakkot/demucs-js)
- [essentia.js docs](https://mtg.github.io/essentia.js/docs)
- [wavesurfer.js Regions plugin](https://wavesurfer.xyz/docs/plugins/regions/)
- [WebGPU in major browsers](https://web.dev/blog/webgpu-supported-major-browsers)
- [Storage for the web](https://web.dev/articles/storage-for-the-web), [WebKit storage policy](https://webkit.org/?p=14403)
- [Safari in iOS 26](https://www.macrumors.com/guide/ios-26-safari-features/)
