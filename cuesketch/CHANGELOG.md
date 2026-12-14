# Changelog

## Type a label right after marking

- Start typing straight after you mark and the letters go into that marker's Label box: it opens in the inspector
  with the cursor in Label. Works while playing too. Press Enter or Esc to hand the keys back, so Space plays and M
  marks again. M itself always marks (it's the tap key), so a label can't start with M this way; click into Label for
  that. Doing anything else first (a skip, a click, another shortcut) and letters are shortcuts again.

## Report a bug

- A **Report a bug** button sits in the top bar (bug icon; icon-only on phones). It opens a short form: what kind
  (something broke, an idea, other), what happened, what you expected, and an optional email for a reply.
- **Technical details** (app version, browser, screen, storage use, how many songs and markers are in the open
  project, recent errors) are attached unless you untick them, and “See exactly what's included” shows all of it.
  No audio, file names, song names or project content is ever sent.
- Also reachable from Help, from the error message when something fails (prefilled with the error), and from the
  crash screen.
- Offline? The report waits on the device and sends itself when you're back online.
- Reports go to a small server function on the same site (`/api/feedback`), are stored in a private database, and
  ping the owner's phone through a private ntfy topic (the ping carries the message only, never the reply email).
  Limited to 8 reports an hour from one network; a hidden spam trap drops bots.
- The owner reads and closes reports at `/#inbox`, which needs the owner's inbox key.

## New icon

- Simpler icon that shows what CueSketch is now: a song's sections on a timeline (blue, teal, pink), the intensity
  line building across them, and a cue at the peak (the app's yellow accent). Replaces the three-beams-and-waveform
  icon, which was busy at small sizes.

## Projects manager

The Projects button (the CueSketch name, top left) now opens a full-screen manager for every project on this device:

- **New project**: name it first (optional), then start it from a song file or from its stems. Made while a folder
  is open, it goes in that folder.
- **Folders**: add, rename and delete folders in the side bar (deleting a folder keeps its projects). File a project
  with ⋯ → Move, by dragging it onto a folder (desktop), or several at once with the check boxes. “Not in a
  folder” lists the rest. The view remembers which folder you were in and how you sorted.
- **Rename, duplicate, save a copy** from each project's ⋯ menu. Search covers project and song names; sort by last
  edited, name, newest or size.
- **Trash** instead of instant delete: a project moved to the Trash closes if it was open, can be restored (or just
  opened) for 30 days, then is deleted for good. “Empty Trash” and “Delete for good” are there when you mean it.
- The open project's Save / Save as / Save to folder controls and your recent files are at the top, plus how much
  storage CueSketch is using on this device.
- Folders and the Trash only organise this device. They aren't written into project files and don't change them.

## Tempo box folds away

- The “Tempo and key” box in the song panel folds to one line (BPM · key · time signature) once a song is analysed
  and its suggested sections are dealt with. Tap the line to open the grid, tempo and import tools; it remembers
  whether you left it open. It opens by itself while analysing, before the first analysis, and while there are
  suggested sections to accept. With nothing selected, the right-hand panel now fits on a laptop screen.

## Separation runtime from a free CDN

- The stem-separation engine (ONNX Runtime, 6.4 MB compressed) now downloads from the free jsDelivr CDN, pinned to
  the exact version CueSketch was built and tested with, instead of from the site's own host. The site now serves
  only the ~200 KB app. If the CDN can't be reached, the app quietly uses its own copy, as before. Either way the
  service worker keeps it after the first separation. Only these program files come from the CDN; no audio or
  project data is ever sent anywhere.

## UI pass 2 — your notes from the first review

- **Stem lanes** are taller (30 px) and you can tap anywhere on one to turn that stem on or off. A muted stem's label
  says “(off)”.
- **Full mix or stems, not both.** Turning the full mix on mutes every stem; turning any stem on (lane tap, mixer,
  solo or a Listen-for preset) mutes the full mix. The “Full mix: on/off” tag at the top-left of the waveform toggles
  it, and the mix waveform dims when it's off.
- **Tap a marker row to mark on it.** With layers, tapping an empty spot in a row (Snare, Haze…) makes it the layer
  Mark uses, including effect-span layers. The active row is highlighted. The layer menu still works.
- **Intensity is a line per section, from a start point to an end point**, so a bridge or build can rise. Drag near a
  section's start or end in the intensity lane to move that point; drag the middle to move both. The inspector has
  Start and End sliders. Sheets show “40→80%”, the graph and summary follow the ramps.
- **Palettes have their own lane**, under intensity, independent of sections. A song starts with one palette for its
  whole length; split it at the playhead with **P** (or “Split at playhead”), drag a split line to move it, tap a
  stretch to pick its palette (number keys work too), “Remove split” merges it back. A split inside a section becomes
  a point cue (“Palette: Fire”) in the cue list. Songs planned with per-section palettes are converted automatically.
- **Space only plays and pauses.** It no longer adds a hit when the Mark button has focus (Enter still does).
- **Hits are not always flashes.** A hit layer's default desk action is now **Go**, and any single marker can have
  its own desk settings under “On the desk” in its inspector (as cue / executor / call / note / left out, executor,
  action, fade, description), falling back to its layer's.
- **Compact inspector**: smaller intensity graph, tighter spacing and chips, the getting-started list shortened, song
  title/artist/notes folded away, the tip removed, shorter grid-nudge buttons.
- **Autosave to the file.** Everything was already saved on the device as you work (within half a second). Now, once a
  project has been saved to a file (desktop Chrome or Edge), that file is kept up to date too: a few seconds after you
  stop editing, at most every 10 s, never during playback, with the packing and writing done in a background worker so
  the timeline doesn't stutter. It only writes when the browser has already allowed it (after a browser restart, one
  manual Save re-allows it). Turn it off with “Keep this file up to date” next to Save.
- The separate look strip is gone; the palette lane replaces it.

## Phases 5, 8 and 7 — ready for review (done together, at your request)

### Stems (Phase 5)

- **Add stems** from the new **Stems** button (top bar; on a phone, the first button under the timeline), or drop
  several files at once: names like “Drums”, “Bass”, “Vox”, “BGV”, “Keys”, “Gtr”, “Click” are recognised, and you
  can change any stem's type. Stems that don't match the song's length (more than 50 ms) or sample rate get a
  warning.
- **Start from stems**: with no full mix, “Start from stems…” on the start page (or dropping a set of stems) makes
  one song whose waveform and analysis come from the stems added together. The title comes from the names the
  files share.
- **Mixer**: mute, solo and level per stem and for the full mix. With stems the full mix starts muted (the stems
  already add up to it). **Listen for** presets: Hits (drums alone), Vocal entries, Groove (drums and bass), No
  vocals. Mixer settings are saved with the song but aren't undo steps.
- **Stem lanes** under the waveform, in each stem's colour, dimmed when you can't hear it. Switch them off in the
  mixer.
- **Suggest hits**: from a stem's onsets (found when it's added), with a “fewer, stronger ↔ more” slider and an
  option to use only the A–B selection. The hits go on a layer named after the stem (“Drums hits”) and skip any
  already marked. One undo removes them.
- **Two ways to play**: decoded in memory (sample-accurate, the default on computers) or streamed from disk (little
  memory, re-synced whenever a stem drifts more than 30 ms; the default on iPhone and iPad and for very long sets).
  Change it under This device → Stem playback.
- A full backup includes the stems. A stem missing from this device is left out of the backup, not an error.
- “Where do stems come from?” help in the mixer: multitrack services you already use, separation apps, or the
  in-app separation below.

### In-browser stem separation (Phase 8)

- **Separate this song** (in the Stems sheet) splits the full mix into drums, bass, vocals and other with Demucs v4,
  on this device. Your audio is never sent anywhere.
- It needs a **one-time 181 MB model download**, only when you ask for it, with progress and cancel. The model is
  checked against its fingerprint and kept on the device; “Delete model” removes it.
- It runs in the background with progress, time left and cancel, on the graphics card (WebGPU) where available and
  on the processor otherwise. On a test machine's processor (3 threads) it ran at roughly the song's own speed; a graphics card is
  much faster.
- Warnings before you start on iPhone/iPad (often runs out of memory), low-memory devices, songs over 10 minutes,
  and no WebGPU.
- “Separate again” replaces the stems it made before; stems you added yourself stay.

### UI rehaul (Phase 7, first pass)

- **One icon set** in place of text symbols (⏮ ▶ ↶…), which iPhones sometimes drew as emoji.
- **Top bar** holds the song tools: Stems, Palettes, Export. Labels hide on narrower screens; on a phone the tools
  move under the timeline.
- **Toolbar** is one row of joined groups: history, view (zoom, fit, follow), loop (A, B, Loop), snap and speed, and
  a **?** for help. It no longer wraps onto two rows at 1280 px. On a phone it scrolls sideways.
- **Shortcuts and help** sheet (press **?**): the five steps of planning a song and every shortcut. The long hint
  line under the toolbar is now one short line.
- **First run**: the start page shows the three steps (Import, Sketch, Program). A **Getting started** checklist in
  the Song panel ticks itself off as you go (analyse, split, mark, palette), and hides for good when closed.
- An empty look strip says what it's for. Focus rings show clearly for keyboard use, controls are 40 px with a mouse
  and 44 px on touch, and motion is reduced when the system asks for it.
- This pass came from my own review rather than a list of your pain points, so expect a round of tweaks once you've
  used it.

### Deviations

- **Dependencies**: `onnxruntime-web` (the separation runtime, about 29 MB of WebAssembly) and `demucs-web` (31 KB).
  The runtime counts under the plan's stem-separation exemption from the 500 KB rule. It's self-hosted under `/ort/`
  and loaded only when you separate a song; the service worker keeps it after first use, so separation then works
  offline. Nothing is added to the normal app download.
- Stems that don't line up are warned about but not padded or trimmed: playback lines up their starts anyway.
- Separation keeps the finished stems in memory as 16-bit audio (about 170 MB for a 4-minute song) and saves them when
  done, rather than writing each to disk as it completes.
- The model is downloaded from Hugging Face, where it is published; that is the one network request separation
  makes.

## Phase 6 — ready for review (brought forward, redesigned)

You asked to cut the stage preview, put that effort into documents for programming, and add effect spans and a
looks section. Phase 6 now does that; stems (Phase 5) come next.

### Export sheets (toolbar → Export, or ⌘P / Ctrl+P)

- **Markers on the desk**: for each marker type and each layer, choose what it is on the desk: a cue in the main
  list, an executor (number, action, fade, description), an operator call, a note only, or left out. Layers use
  their type's settings until you change them. The main list has an executor, first cue, step and default fade;
  a section can have its own fade (inspector).
- **Cues from the plan**: sections are cues 1, 2, 3…; look changes become point cues (2.1); a linked repeat says
  “Same look as cue 2 (Chorus 1)”.
- **Pages**, each optional: Overview (intensity graph, look strip), Looks, Cue sheet, Executors, Palette cards; a
  set-list cover when printing the whole project. Live preview as you change settings.
- **Cue sheet columns**: pick and reorder (Cue, Time, Until, Timecode, Bar, Section, Event, Type, Exec, Action, Fade,
  Description, Palette, Intensity, Themes, Notes, tick box), with presets: Programming, Operator / busking,
  Timecode. Rows for executors, operator calls and notes can be switched off.
- **Out**: Print / PDF (A4 or Letter, landscape or portrait, always black on white), CSV, Copy table (paste into a
  spreadsheet), Audacity labels, MIDI (a marker per cue and a note per executor, at the song's tempo). Timecode at
  24/25/30 fps from a start time, each song on its own hour if you like.
- Settings are saved with the project and shared by all its songs. Desk edits undo like any other edit.

### Looks: overall feel and colours per section

- **Overall feel** field for each song (Song panel), printed at the top of the Looks page with a summary worked
  out from the plan (where it starts, peaks and ends, the most used themes, how many palettes).
- The Looks page lists each section's intensity, feel (moods, motion, theme descriptions), and its stage colours
  by role (back wash, front wash, beams/accent, audience) with hex values: what the stage preview showed, as a
  table. Look changes inside a section and linked repeats are noted.
- Under the intensity graph, the current section's role colours and themes follow playback.

### Effect spans (new marker type)

- A fifth marker type, **Effect span**, for running effects (phasers, chases, held strobes): drawn as a bar from
  start to end. On a layer set to Effect span, Mark says **Start**: press it (or M) while playing to start, again to
  end (pausing ends it too). Paused, it drops a one-bar span. Drag the bar to move it and its end to resize.
- Spans default to an executor with On / Off, fill the **Until** column on the cue sheet, show start–end on the
  executor sheet, and are held notes in the MIDI file.

### Removed

- The stage preview. The intensity graph (side panel) and the Looks page replace it.

## Plan changes

- Phase 6 redesigned as programming sheets and brought forward before stems (Phase 5). The stage preview is cut.

- Added Phase 7, **UI rehaul**, at your request. In-browser stem separation moves to Phase 8 (still optional).

## Phase 4 — ready for review

### Review views

- **Intensity lane** (bottom of the timeline): each section's intensity (0–100) is a level drawn over the analysed
  energy curve, so you can check the plan builds with the music. Drag up or down on a section to set it, in steps
  of 5 (on a phone, tap the section first, then drag). A drag is one undo step. Linked repeats move together.
- **Look strip** (under the timeline): the whole song as one band of colour, each section's palette stacked top
  to bottom and dimmed by its intensity; look-change markers switch the palette where they fall. The playhead runs
  along it, and tapping it jumps there.
- **Stage preview** (top of the right panel, or below the timeline on a phone): a simple 2D stage with back wash,
  beams, front wash and audience, coloured from the palette's stage roles and following playback. Motion themes
  move it on the beat grid: pulse breathes, chase steps the beams, slow sways them, strobe blinks on each beat
  (never faster than the beat). Hit markers with a palette flash it. It stays still if the device asks for
  reduced motion, and it can be folded away. Illustrative only, as planned.
- Phone top bar: Device shows just its status dot and Install an icon on narrow screens, so the song name fits.

### Fixes

- The Projects sheet re-read the project list in a loop while it was open, which made saving from it very slow.

### Projects with several songs (your request, added to the plan)

- A project now holds a set list of songs. **Songs** (the song name in the top bar, which shows “2/5”) lists them:
  rename the project, open, reorder or remove songs, and **Add songs…** (several at once). **Page Up / Page Down**
  switch songs. Dropping audio on an open project asks whether to add it or start a new project.
- Palettes, themes and marker layers belong to the project, so every song in a set shares them. Sections,
  markers, analysis and notes stay per song.
- Data: schema 2. `ProjectDoc` holds `songs[]` and `currentSongId` plus the shared parts. Older projects and
  backup files open as a project with one song. Deviation from the plan, which had one song per project.

### Save, Save as, Save to folder, Open recent (your request)

- **Save** (top bar, or ⌘S / Ctrl+S) writes the project to one `.cuesketch` file and keeps updating that same
  file, so you don't end up with a pile of copies. The first Save asks where; **Save as…** (⇧⌘S) picks a new file.
  The button shows a dot when there are changes since the last save. Projects are still kept on the device
  automatically; the file is your backup and how you move a project.
- **Save to folder** saves as “Project name.cuesketch” in a folder you choose once. If a different project there
  already has that name it becomes “Project name 2.cuesketch” instead of overwriting it. **Change folder…** picks
  another.
- **Open recent** (Projects sheet) lists the last 12 files. Opening one you already have on the device doesn't
  make a second copy: if the device copy is newer it opens that and says so, otherwise it updates it from the file.
- These need the File System Access API, so they work in desktop Chrome and Edge. On iPhone and Safari, Save
  shares or downloads a copy with the same file name every time, so Files offers to replace it.

### Marker layers (your request, added to the plan)

- **Layers** are named, coloured rows of markers for a recurring sound or cue (“Snare”, “Blinders”, “Vocal in”).
  The markers lane shows one row per layer (plus the general Markers row), and the timeline grows to fit them.
- **The layer button** next to Mark shows the active layer; the Mark button takes its colour and name. Mark and M
  add to that layer, with the layer's kind (hit, look change, cue or idea). **Shift+1–9** switches layers,
  **Shift+0** goes back to Markers. The active layer is remembered per song.
- **Layers sheet** (tap the layer button): add, rename, recolour, set the kind, hide/show, reorder, delete (its
  markers move to Markers). Hidden layers are skipped by ⏮ ⏭ / `[` `]`, so hiding the others steps through one cue.
- **Marker inspector**: move a marker to another layer, and **Copy to every repeat**, which puts the marker at the
  same spot in every repeat of its section (same type, linked, or same analysis group). With a beat grid it counts
  beats from the section start, so it lands on the same hit even if the tempo drifts; it skips repeats that
  already have it.
- Data: `Project.layers` and `Marker.layerId` (optional; older projects and backups load with no layers).

### Palettes and themes (so far)

- Palette sheet (toolbar → Palettes, or from a section or marker): this song's palettes, 13 presets, and **My
  library** shared across songs. Tap to apply to the selected section(s) or marker; **1–9** apply the song's
  palettes to the selection or the section at the playhead.
- Palette editor: 2–6 colours, each with hex, optional name (a description is shown otherwise) and stage role
  (back wash, front wash, accent/beams, audience, primary). Colour wheel with lightness, harmonies built in OKLCH
  (complementary, analogous, triadic, split, square, shades), and **From an image…** (album art, moodboard) which
  picks the main colours, favouring vivid ones. The image never leaves the device.
- Themes: mood (warm, cold, intimate, huge, chaotic) and motion (still, slow, pulse, chase, strobe) chips per
  section, plus your own themes with a description.
- Linked sections share one look: changing the palette, themes or intensity of Chorus 2 changes Chorus 1's too.
  Unlinking keeps a copy that can then diverge.
- Look-change markers with a palette override the section's palette until the section ends; hit markers with a
  palette flash it in the stage preview.
- Deviation: palettes from images use a small built-in k-means instead of node-vibrant (one less dependency,
  about 2 KB). culori is used as planned (6.5 KB gzipped).

### Other

- Installed apps now check for a new version each time you come back to them (at most once a minute) and hourly
  while open, not only when they fully relaunch. The "A new version is ready · Reload" prompt still lets you choose
  when, so an update never interrupts playback or an edit.
- Browsers too old to run CueSketch now show a message instead of a blank page.

## Phase 3 — Analysis (2026-12-13)

- **Automatic analysis on import**, in a Web Worker so playback and editing stay responsive. A 6-minute song
  takes about 1–2 s on a laptop. Shows progress in the Song panel, with a Cancel button. Results are stored in the
  project (`analysis`), so a project is never analysed twice unless you press **Re-analyse**.
  - **Tempo + beat grid**: onset-strength autocorrelation with a tempo prior, then dynamic-programming beat
    tracking (Ellis 2007). Reported BPM is the least-squares fit over the tracked beats.
  - **Beat 1 (downbeats)**: chooses the bar phase where low-frequency onsets (kick) and harmony changes land.
  - **Key**: chroma + Krumhansl–Kessler profiles (major/minor).
  - **Energy curve**: RMS every 0.1 s, drawn as a new lane under the markers.
  - **Suggested sections**: bar-synchronous chroma and timbre (MFCC) self-similarity, checkerboard novelty,
    boundaries snapped to bars (preferring 4-bar phrases). Sections that sound alike get the same group letter and
    colour ("Part B" … "Part B"), so you can see likely repeats. They appear dashed until you give one a type or
    press **Accept all**. If you already had sections, the suggestions are kept aside and offered as "Use the
    suggested sections instead" (undoable).
- **Every result is an editable suggestion** (Song panel → Tempo, key and structure):
  - **Feels like ½ / ×2** (and ÷3 / ×3 in 6/8 or 12/8) to fix half/double-time picks.
  - **Time signature** 4/4, 3/4, 6/8, 12/8, 2/4.
  - **Beat 1 is here**: put the playhead on a downbeat and press it.
  - **Grid ← / → 10 ms** nudges.
  - **Tap tempo…**: play the song and tap along from beat 1 (eight taps or more). Uses the calibrated tap latency,
    fits a straight line through the taps, and replaces the grid. Good for rubato or drumless ballads.
  - **Import allin1…**: load the JSON from the allin1 analyzer run on a computer. Its beats, downbeats and
    sections replace ours (sections as suggestions).
- **Bar.beat readout** next to the time (16.1 = bar 16, beat 1), plus BPM and key on wide screens.
- **Beat grid on the waveform**: faint lines for beats, stronger lines with bar numbers for downbeats.
- **Snap** (toolbar): Off / Beat / Bar. Split, selections, section edges and marker drags snap to the grid; hold
  Alt (Option) while dragging to skip it. Taps on the Mark button are **not** snapped, so live marks keep their
  real timing.

### Fixes after review

- Reported: the page went blank after a few seconds. I couldn't reproduce it in Chrome, so I added:
  - **Error screen** instead of a blank page, showing the message, with Reload, "Reload without opening the
    song" and Copy details.
  - **Problems log** in the Device sheet (last 10 errors, with Copy and Clear).
  - **Crash-loop guard**: if the page dies while opening or analysing a song (for example iOS closing a tab that
    ran out of memory), the next launch doesn't repeat that step automatically and says so.
- Test fixtures are written atomically, so parallel test workers no longer read half-written files.

### Deviations from the plan

- **Own TypeScript DSP instead of essentia.js** (your choice). essentia.js is AGPL-3.0, which would cover the
  whole app, and its WASM is ~585 KB gzipped, over the 500 KB limit. The analysis code adds about 10 KB.
- The `Section` type gained an optional `group` (the similarity letter). Older projects and backups still load.
- **Test set**: the automated tests use synthetic songs (128, 96, 140 and 120 BPM in 4/4, a 72 BPM ballad
  checked for the half/double offer, a 6/8 song, plus key and ABAB-structure cases). The plan's real 10-song
  check (two slow worship ballads, one 6/8 song) can't run here because the audio is copyrighted and stays on
  your device. Please run it before accepting this phase.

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
