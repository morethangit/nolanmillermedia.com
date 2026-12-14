import { create } from 'zustand';
import { engine, type BackendKind, type TrackSource } from './audio/AudioEngine';
import { DEFAULT_MIX_CHANNEL, STEM_COLORS, StemSum, commonTitle, guessKind, mixerGains, stemLabel } from './audio/stems';
import type { LoopRange } from './audio/clock';
import { computePeaks, decodePeaks, encodePeaks, type Peaks } from './audio/peaks';
import { setInflight, takeInflight } from './crash';
import { analyzeStem, runAnalysis, type AnalysisJob } from './analysis/client';
import type { AnalysisResult } from './analysis/analyze';
import {
  beatsPerBar, downbeatsFrom, nearestBeat, parseAllin1, retempo, shiftGrid, snapTime, suggestionSections, uniformGrid,
  withDownbeats, type SnapMode, type TempoFactor,
} from './model/grid';
import {
  acceptAll, addMarker, deleteMarker, deleteSection, ensurePalette, lookRegionAt, looksOf, nextMarker, prevMarker, removeLook, sectionAt, setLookPalette, splitAt, splitLook, updateLayer, updateMarker, visibleMarkers,
} from './model/ops';
import { mergeView, newProjectDoc, newSong, projectAssets, uid, viewOf } from './model/project';
import type { Analysis, Channel, MarkerKind, Palette, Project, ProjectDoc, Stem, StemKind } from './model/types';
import { audioPath, extOf, peaksPath, readFile, sha256, writeFile, type AssetRef } from './storage/assets';
import { exportBundle, exportPlan, importProjectFile } from './storage/bundle';
import * as files from './storage/files';
import { collectAudio, deleteProject, docOf, getFolders, getMeta, getProject, listProjects, markBackedUp, placeProject, saveProject, setFolders, setMeta, type Folder, type ProjectRow } from './storage/db';
import { clampView, fitView, follow as followView, zoomAt, type View } from './timeline/view';

export type Song = { asset: AssetRef; peaks: Peaks; peaksFrom: 'cache' | 'computed'; stemPeaks?: Record<string, Peaks> };
export type EngineChoice = 'auto' | BackendKind;
const ENGINE_KEY = 'cuesketch.engine';
export type LoadStage = 'reading' | 'decoding' | 'waveform' | 'saving';
export type Selected = { kind: 'section' | 'marker' | 'look'; id: string } | null;

const HISTORY_LIMIT = 300;
const LATENCY_KEY = 'cuesketch.tapLatencyMs';
const SNAP_KEY = 'cuesketch.snap';
const OLD_LAST_SONG = 'cuesketch.lastSong'; // Phase 1

type State = {
  /** The open project as stored: all its songs. */
  doc: ProjectDoc | null;
  /** The open song, as the editor sees it (see Project in types.ts). */
  project: Project | null;
  song: Song | null;
  /** project is open but its audio isn't on this device (plan-only import) */
  audioMissing: boolean;
  loading: { name: string; stage: LoadStage } | null;
  error: string | null;
  notice: string | null;
  past: Project[];
  future: Project[];
  selected: Selected;
  lastBackupAt: string | null;
  library: ProjectRow[];
  folders: Folder[];
  latencyMs: number;
  playing: boolean;
  selection: LoopRange | null;
  loopOn: boolean;
  rate: number;
  view: View;
  viewWidth: number;
  following: boolean;
  analyzing: { stage: string; fraction: number } | null;
  snap: SnapMode;
  /** Which project fileLink describes. */
  fileLinkFor: string | null;
  /** The file on disk this project saves to (desktop Chrome/Edge), if any. */
  fileLink: { name: string; savedAt: string; folder?: string } | null;
  recentFiles: files.RecentFile[];
  saving: boolean;
  /** Keep the project's linked file up to date automatically (only where the browser already allows writing it). */
  autoFile: boolean;
  /** Last automatic file save: when, or why it failed. */
  autoFileState: { at?: string; error?: string; busy?: boolean };
  /** Marker layer that Mark / M adds to; null = the general row. */
  activeLayer: string | null;
  /** An effect span started with Mark while playing, waiting for the second Mark to end it. */
  openSpan: string | null;
  /** The marker just made with Mark: typing a letter next starts its label. */
  lastMarked: string | null;
  /** Marker whose Label box the inspector should focus (set by typing after a mark). */
  labelFocus: string | null;
  /** Palettes saved across projects (Dexie meta 'paletteLibrary'). */
  paletteLibrary: Palette[];
  /** Stems being read or added: what's happening, for a progress line. */
  stemsBusy: string | null;
  /** Stem files this device doesn't have, for the open song. */
  stemsMissing: number;
  /** Playback engine setting, and which one is in use. */
  engineChoice: EngineChoice;
  engineKind: BackendKind;
  /** Stem lanes shown in the timeline. */
  showStems: boolean;
};

type Actions = {
  /** Sections a look action applies to: the selected section, those under the A–B selection, or the one at the playhead. */
  lookTargets(): string[];
  setActiveLayer(id: string | null): void;
  /** Apply a palette (adding it to the project if needed) to the selected marker or the look targets. */
  applyPalette(pal: Palette | null): void;
  /** 1–9: apply the project's nth palette. */
  quickPalette(n: number): void;
  loadPaletteLibrary(): Promise<void>;
  saveToLibrary(pal: Palette): Promise<void>;
  removeFromLibrary(id: string): Promise<void>;
  analyze(auto?: boolean): void;
  cancelAnalysis(): void;
  setTempo(how: TempoFactor): void;
  setBeatOne(t?: number): void;
  setTimeSignature(ts: [number, number]): void;
  nudgeGrid(dt: number): void;
  applyTapGrid(bpm: number, first: number): void;
  importAllin1(file: File): Promise<void>;
  applySuggestions(): void;
  acceptAllSections(): void;
  setSnap(mode: SnapMode): void;
  /** Snap a time per the current mode. `what` decides which modes apply; Alt (`bypass`) skips snapping. */
  snapT(t: number, what: 'marker' | 'edge', bypass?: boolean): number;

  /**
   * Save the project to its file. 'share' means this browser can't write files: show the share/download sheet.
   */
  save(how?: 'save' | 'saveAs' | 'folder' | 'chooseFolder'): Promise<'saved' | 'cancelled' | 'share'>;
  openFile(): Promise<void>;
  openRecent(i: number): Promise<void>;
  forgetRecent(i: number): Promise<void>;
  refreshFiles(): Promise<void>;
  importAudio(file: File): Promise<void>;
  /** Add songs to the open project (or start one), and open the first one added. */
  addSongs(files: File[]): Promise<void>;
  openSong(songId: string): Promise<void>;
  removeSong(songId: string): Promise<void>;
  moveSong(songId: string, dir: -1 | 1): void;
  renameProject(title: string): void;
  relinkAudio(file: File): Promise<void>;
  openProject(id: string, songId?: string): Promise<void>;
  restoreLast(): Promise<void>;
  refreshLibrary(): Promise<void>;
  duplicateProject(id: string): Promise<void>;
  removeProject(id: string): Promise<void>;
  /** The next project made from a song or stems gets this name and folder (set by the Projects view's New). */
  setNewProjectPrefs(p: { title?: string; folderId?: string } | null): void;
  renameProjectById(id: string, title: string): Promise<void>;
  moveProjects(ids: string[], folderId: string | null): Promise<void>;
  trashProjects(ids: string[]): Promise<void>;
  restoreProjects(ids: string[]): Promise<void>;
  emptyTrash(): Promise<void>;
  createFolder(name: string): Promise<string>;
  renameFolder(id: string, name: string): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  importProject(file: File): Promise<void>;
  buildBackup(kind: 'bundle' | 'plan', id?: string): Promise<File>;
  backupSaved(id?: string): Promise<void>;

  edit(fn: (p: Project) => Project, coalesce?: string): void;
  endGesture(): void;
  undo(): void;
  redo(): void;
  select(sel: Selected): void;
  splitAtPlayhead(): void;
  /** Drop a marker now. `at` is the engine time captured at the tap; latency compensation is applied here. */
  mark(at?: number, kind?: MarkerKind): void;
  jumpMarker(dir: 1 | -1): void;
  /** Type into the label of the marker just made: selects it and focuses its Label box. */
  typeLabel(text: string): boolean;
  /** Stop sending typing to the last marker (any other action). */
  forgetMarked(): void;
  loopRange(start: number, end: number): void;
  /** Add stem files to the open song (or start a song from them, with a mix made from the stems). */
  addStems(files: File[], source?: Stem['source']): Promise<void>;
  /** The decoded mix of the open song (for separation). */
  mixBuffer(): AudioBuffer | null;
  /** Start a new song from stems only; `asNewSong` adds it to the open project instead of a new project. */
  importStems(files: File[], asNewSong?: boolean): Promise<void>;
  removeStem(id: string): void;
  /** Mixer changes: saved with the song, but not undo steps. */
  setStem(id: string, patch: Partial<Pick<Stem, 'gainDb' | 'muted' | 'solo' | 'kind' | 'label' | 'color'>>): void;
  setMixChannel(patch: Partial<Channel>): void;
  /** Turn a stem (or 'mix') on or off, as a tap on its lane does. */
  toggleTrack(id: string): void;
  /** Solo the stems of these kinds (a "listen for" preset); null clears every solo. */
  listenFor(kinds: StemKind[] | null): void;
  /** Add markers at a stem's onsets (whole song, or the A–B selection) on a layer named after it. Returns how many. */
  suggestHits(stemId: string, times: number[]): number;
  setEngineChoice(c: EngineChoice): void;
  setShowStems(on: boolean): void;
  deleteSelected(): void;
  /** Split the palette lane at t (the playhead by default) and select the new stretch. */
  splitPalette(t?: number): void;
  setAutoFile(on: boolean): void;
  setLatency(ms: number): void;

  togglePlay(): Promise<void>;
  seek(t: number): void;
  skip(dt: number): void;
  setSelection(sel: LoopRange | null): void;
  setLoopPoint(which: 'start' | 'end'): void;
  toggleLoop(): void;
  setRate(r: number): void;
  setViewWidth(w: number): void;
  setView(v: View, manual?: boolean): void;
  zoom(factor: number, focalX?: number): void;
  fit(): void;
  setFollowing(on: boolean): void;
  tick(t: number): void;
  dismissError(): void;
  dismissNotice(): void;
};

export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.wave,.aif,.aiff,.m4a,.aac,.mp4,.flac,.ogg,.opus';

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', wave: 'audio/wav', aif: 'audio/aiff', aiff: 'audio/aiff',
  m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
};

const nextFrame = () => new Promise((r) => setTimeout(r, 0));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useStore = create<State & Actions>()((set, get) => {
  engine.on((e) => {
    set({ playing: engine.playing });
    if (e === 'play') set({ following: true });
    // Pausing ends an open effect span where it stopped.
    if ((e === 'pause' || e === 'ended') && useStore.getState().openSpan) useStore.getState().mark(engine.time);
    if ((e === 'pause' || e === 'ended') && fileDirty) scheduleFileSave();
  });

  let currentBuffer: AudioBuffer | null = null;
  let job: AnalysisJob | null = null;
  const skipAuto = new Set<string>(); // projects whose auto-analysis was cancelled or failed this session
  // If the page died during risky work last time, don't repeat it automatically.
  const died = takeInflight();
  const skipRestore = died === 'safe' || !!died?.startsWith('open:');
  let crashNotice: string | null = null;
  if (died?.startsWith('analysis:')) {
    skipAuto.add(died.slice(9));
    crashNotice = 'Last time, the app stopped while analysing this song, so analysis is paused. Press Analyse to try again.';
  } else if (died?.startsWith('open:')) {
    crashNotice = 'Last time, the app stopped while opening a song, so it was not reopened. Open it from Projects.';
  }

  // ── New-project name and folder from the Projects view ────────────────
  let newPrefs: { title?: string; folderId?: string } | null = null;
  const named = (doc: ProjectDoc): ProjectDoc => (newPrefs?.title ? { ...doc, title: newPrefs.title } : doc);
  async function filed(id: string) {
    if (newPrefs?.folderId) await placeProject(id, { folderId: newPrefs.folderId });
    newPrefs = null;
  }
  /** Close the open project (it was deleted or moved to the Trash). */
  function closeProject() {
    clearTimeout(saveTimer);
    engine.unload();
    set({ doc: null, project: null, song: null, audioMissing: false, past: [], future: [], selected: null, selection: null, loopOn: false });
  }
  const TRASH_DAYS = 30;

  // ── Autosave ──────────────────────────────────────────────────────────
  let saveTimer = 0;
  let coalesceKey: string | null = null;
  async function flush() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const d = get().doc;
    if (d) await saveProject(d).catch((e) => set({ error: `Couldn't save: ${msg(e)}` }));
    if (d && fileDirty) scheduleFileSave();
  }

  // The project's file on disk follows a few seconds behind, in a worker, never during playback.
  let fileTimer = 0;
  let fileDirty = false;
  let fileBusy = false;
  let lastFileWrite = 0;
  const FILE_DELAY = 3000;
  const FILE_MIN_GAP = 10000;
  function scheduleFileSave(delay = FILE_DELAY) {
    if (!get().autoFile || !files.canLinkFiles() || !get().fileLink) return;
    clearTimeout(fileTimer);
    const wait = Math.max(delay, lastFileWrite + FILE_MIN_GAP - Date.now());
    fileTimer = window.setTimeout(() => void fileSave(), wait);
  }
  async function fileSave() {
    fileTimer = 0;
    const d = get().doc;
    if (!d || !fileDirty || !get().autoFile) return;
    if (engine.playing || fileBusy || get().saving) return scheduleFileSave();
    fileBusy = true;
    fileDirty = false;
    set({ autoFileState: { ...get().autoFileState, busy: true } });
    try {
      const link = await files.autosaveLinked(d);
      if (link) {
        lastFileWrite = Date.now();
        await markBackedUp(d.id, link.savedAt);
        if (get().doc?.id === d.id) {
          set({ lastBackupAt: link.savedAt, autoFileState: { at: link.savedAt } });
          await get().refreshFiles();
        }
      } else set({ autoFileState: {} });
    } catch (e) {
      fileDirty = true;
      set({ autoFileState: { error: msg(e) } });
    } finally {
      fileBusy = false;
    }
  }
  function scheduleSave() {
    fileDirty = true;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void flush(), 400);
  }
  addEventListener('pagehide', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });

  // ── Audio loading ─────────────────────────────────────────────────────
  /** Decode a file, compute or load cached peaks, optionally save the file into OPFS. */
  async function loadAudio(file: File, save: boolean, expectSha?: string): Promise<{ asset: AssetRef; buffer: AudioBuffer; song: Song }> {
    const name = file.name;
    set({ loading: { name, stage: 'reading' }, error: null });
    const bytes = await file.arrayBuffer();
    const hash = await sha256(bytes);
    if (expectSha && hash !== expectSha) {
      const ok = confirm(
        `“${name}” is not the exact file this project was made with (it may be a different version or encoding). ` +
          'Markers could be out of place. Use it anyway?',
      );
      if (!ok) throw new Error('Re-link cancelled.');
    }
    const ext = extOf(name);
    const saving = save
      ? writeFile(audioPath({ sha256: hash, name }), file).catch((e) => console.warn('Could not save audio', e))
      : Promise.resolve();
    set({ loading: { name, stage: 'decoding' } });
    let buffer: AudioBuffer;
    try {
      buffer = await engine.decode(bytes);
    } catch {
      throw new Error(
        `This browser couldn't decode “${name}”. Try WAV, MP3 or M4A/AAC` +
          (ext === 'flac' || ext === 'ogg' || ext === 'opus' ? '; older Safari versions can’t read this format.' : '.'),
      );
    }
    set({ loading: { name, stage: 'waveform' } });
    await nextFrame();
    let peaks = decodePeaks((await (await readFile(peaksPath(hash)))?.arrayBuffer()) ?? new ArrayBuffer(0));
    let peaksFrom: Song['peaksFrom'] = 'cache';
    if (!peaks || peaks.sampleRate !== buffer.sampleRate) {
      const chans = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
      peaks = computePeaks(chans, buffer.sampleRate);
      peaksFrom = 'computed';
      void writeFile(peaksPath(hash), encodePeaks(peaks), true).catch((e) => console.warn('Could not cache peaks', e));
    }
    set({ loading: { name, stage: 'saving' } });
    await saving;
    const asset: AssetRef = {
      sha256: hash,
      name,
      mime: file.type || MIME[ext] || 'application/octet-stream',
      durationSec: buffer.duration,
      sampleRate: buffer.sampleRate,
      bytes: file.size,
    };
    return { asset, buffer, song: { asset, peaks, peaksFrom } };
  }

  function attach(doc: ProjectDoc, songId: string, buffer: AudioBuffer | null, song: Song | null, lastBackupAt: string | null) {
    const project = viewOf(doc, songId);
    const moved = doc.currentSongId !== project.songId;
    doc = { ...doc, currentSongId: project.songId };
    engine.pause();
    job?.cancel();
    currentBuffer = buffer;
    if (buffer) engine.load(buffer);
    else engine.unload();
    stemSeq++; // drop any stem loading for the previous song
    engine.setRate(get().rate);
    const d = buffer?.duration ?? project.audio.mix?.durationSec ?? 0;
    set({
      doc,
      project,
      song,
      audioMissing: !buffer,
      loading: null,
      past: [],
      future: [],
      selected: null,
      selection: null,
      loopOn: false,
      playing: false,
      following: true,
      lastBackupAt,
      view: fitView(get().viewWidth, d),
      activeLayer: project.layers.some((l) => l.id === localStorage.getItem(`cuesketch.layer.${project.id}`))
        ? localStorage.getItem(`cuesketch.layer.${project.id}`)
        : null,
    });
    coalesceKey = null;
    if (moved) scheduleSave(); // remember which song was open
    if (doc.id !== get().fileLinkFor) void get().refreshFiles();
    void setMeta('lastProjectId', project.id);
    if (buffer && !project.analysis) setTimeout(() => get().analyze(true), 50);
    set({ engineKind: 'buffer', stemsMissing: 0, stemsBusy: null });
    if (buffer && project.audio.stems.length) void loadStems(project);
  }

  // ── Stems ─────────────────────────────────────────────────────────────
  const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  /** Buffer backend unless told otherwise, or on iPhone/iPad with stems, or when decoding them all would be huge. */
  function backendFor(p: Project): BackendKind {
    const c = get().engineChoice;
    if (c !== 'auto') return c;
    if (!p.audio.stems.length) return 'buffer';
    const bytes = [p.audio.mix, ...p.audio.stems.map((s) => s.asset)].reduce((n, a) => n + (a ? a.durationSec * a.sampleRate * 2 * 4 : 0), 0);
    return isIOS() || bytes > 900e6 ? 'media' : 'buffer';
  }

  async function cachedPeaks(a: AssetRef): Promise<Peaks | null> {
    const pk = decodePeaks((await (await readFile(peaksPath(a.sha256)))?.arrayBuffer()) ?? new ArrayBuffer(0));
    return pk && pk.sampleRate === a.sampleRate ? pk : null;
  }
  function peaksOf(a: AssetRef, buffer: AudioBuffer): Peaks {
    const pk = computePeaks(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate);
    void writeFile(peaksPath(a.sha256), encodePeaks(pk), true).catch(() => {});
    return pk;
  }

  let stemSeq = 0;
  /** After the mix is up: read the song's stems and play them together with it. */
  async function loadStems(p: Project) {
    const seq = ++stemSeq;
    const kind = backendFor(p);
    set({ stemsBusy: 'Loading stems…' });
    try {
      const tracks: TrackSource[] = [];
      const peaks: Record<string, Peaks> = {};
      let missing = 0;
      const mix = p.audio.mix;
      if (mix) {
        if (kind === 'buffer' && currentBuffer) tracks.push({ id: 'mix', buffer: currentBuffer, duration: currentBuffer.duration });
        else {
          const f = await readFile(audioPath(mix));
          if (f) tracks.push({ id: 'mix', file: f, duration: mix.durationSec });
        }
      }
      for (const st of p.audio.stems) {
        const f = await readFile(audioPath(st.asset));
        if (seq !== stemSeq) return;
        if (!f) {
          missing++;
          continue;
        }
        let pk = await cachedPeaks(st.asset);
        let buf: AudioBuffer | undefined;
        if (kind === 'buffer' || !pk) buf = await engine.decode(await f.arrayBuffer());
        if (seq !== stemSeq) return;
        if (!pk && buf) pk = peaksOf(st.asset, buf);
        if (pk) peaks[st.id] = pk;
        tracks.push(kind === 'buffer' ? { id: st.id, buffer: buf!, duration: buf!.duration } : { id: st.id, file: f, duration: st.asset.durationSec });
      }
      if (seq !== stemSeq || get().project?.songId !== p.songId) return;
      const at = engine.time;
      const wasPlaying = engine.playing;
      engine.loadTracks(tracks, kind);
      engine.setRate(get().rate);
      const { selection, loopOn } = get();
      if (loopOn && selection) engine.setLoop(selection);
      engine.seek(at);
      engine.setGains(mixerGains(get().project!.audio));
      const song = get().song;
      set({ song: song ? { ...song, stemPeaks: peaks } : song, engineKind: kind, stemsMissing: missing, playing: false });
      if (wasPlaying) void engine.play();
    } catch (e) {
      set({ error: `Couldn't load the stems: ${msg(e)}` });
    } finally {
      if (seq === stemSeq) set({ stemsBusy: null });
    }
  }

  /** Re-apply the mixer, and reload the stems if undo/redo changed which there are. */
  function afterAudioChange(before: Project, after: Project) {
    engine.setGains(mixerGains(after.audio));
    const ids = (p: Project) => p.audio.stems.map((s) => s.id).join();
    if (ids(before) !== ids(after)) void loadStems(after);
  }

  function mutateAudio(f: (a: Project['audio']) => Project['audio']) {
    const p = get().project;
    if (!p) return;
    const project = { ...p, audio: f(p.audio), updatedAt: new Date().toISOString() };
    set({ project, doc: mergeView(get().doc!, project) });
    scheduleSave();
    engine.setGains(mixerGains(project.audio));
  }

  /** Save, decode and analyse one stem file. Warns (in `warn`) if it doesn't line up with `ref`. */
  async function readStem(file: File, title: string, ref: AssetRef | undefined, warn: string[], source: Stem['source'] = 'upload'): Promise<{ stem: Stem; buffer: AudioBuffer }> {
    const bytes = await file.arrayBuffer();
    const hash = await sha256(bytes);
    const ext = extOf(file.name);
    const saving = writeFile(audioPath({ sha256: hash, name: file.name }), file);
    let buffer: AudioBuffer;
    try {
      buffer = await engine.decode(bytes);
    } catch {
      throw new Error(`This browser couldn't decode “${file.name}”. Try WAV, MP3 or M4A/AAC.`);
    }
    const asset: AssetRef = {
      sha256: hash,
      name: file.name,
      mime: file.type || MIME[ext] || 'application/octet-stream',
      durationSec: buffer.duration,
      sampleRate: buffer.sampleRate,
      bytes: file.size,
    };
    if (ref && Math.abs(ref.durationSec - buffer.duration) > 0.05)
      warn.push(`“${file.name}” is ${(buffer.duration - ref.durationSec).toFixed(2)} s ${buffer.duration > ref.durationSec ? 'longer' : 'shorter'} than the song: check it starts at the same point.`);
    if (ref && ref.sampleRate !== buffer.sampleRate) warn.push(`“${file.name}” is ${buffer.sampleRate / 1000} kHz; the song is ${ref.sampleRate / 1000} kHz.`);
    peaksOf(asset, buffer);
    const analysis = await analyzeStem(buffer).catch(() => undefined);
    await saving;
    const kind = guessKind(file.name);
    return {
      stem: {
        id: uid(),
        kind,
        label: stemLabel(file.name, title),
        asset,
        gainDb: 0,
        muted: false,
        solo: false,
        color: STEM_COLORS[kind],
        source,
        ...(analysis ? { analysis } : {}),
      },
      buffer,
    };
  }

  /** Open one song of a project: load its audio (if this device has it) and show it. */
  async function openSongOf(doc: ProjectDoc, songId: string, lastBackupAt: string | null) {
    const v = viewOf(doc, songId);
    set({ loading: { name: v.title, stage: 'reading' } });
    setInflight(`open:${doc.id}`);
    try {
      const { buffer, song } = await openAudioFor(v);
      attach(doc, v.songId, buffer, song, lastBackupAt);
    } finally {
      setInflight(null);
    }
  }

  async function openAudioFor(p: Project): Promise<{ buffer: AudioBuffer | null; song: Song | null }> {
    const mix = p.audio.mix;
    if (!mix) return { buffer: null, song: null };
    const f = await readFile(audioPath(mix));
    if (!f) return { buffer: null, song: null };
    const r = await loadAudio(new File([f], mix.name, { type: mix.mime }), false);
    return { buffer: r.buffer, song: { ...r.song, asset: mix } };
  }

  /**
   * Open a project file the user chose to open (not "import a backup"): if this device has the same project, the
   * newer of the two wins, so opening your own file never makes a second copy.
   */
  async function openProjectFromFile(file: File): Promise<string | null> {
    await flush();
    set({ loading: { name: file.name, stage: 'reading' }, error: null });
    try {
      const { project, missing } = await importProjectFile(file);
      const existing = await getProject(project.id);
      if (existing && existing.updatedAt > project.updatedAt) {
        set({ loading: null, notice: 'This device has newer changes than the file, so it opened those. Save to update the file.' });
      } else {
        await saveProject(project);
        set({ loading: null });
        if (get().doc?.id === project.id) set({ doc: null, project: null }); // reload the open copy from the file
        if (missing) set({ notice: `${missing} song${missing > 1 ? 's' : ''} in this file have no audio: open each to re-link it.` });
      }
      await get().refreshLibrary();
      await get().openProject(project.id);
      return project.id;
    } catch (e) {
      set({ loading: null, error: msg(e) });
      return null;
    }
  }

  const duration = () => get().song?.asset.durationSec ?? get().project?.audio.mix?.durationSec ?? 0;

  return {
    doc: null,
    project: null,
    song: null,
    audioMissing: false,
    loading: null,
    error: null,
    notice: null,
    past: [],
    future: [],
    selected: null,
    lastBackupAt: null,
    library: [],
    folders: [],
    latencyMs: Number(localStorage.getItem(LATENCY_KEY) ?? 0) || 0,
    playing: false,
    selection: null,
    loopOn: false,
    rate: 1,
    view: { start: 0, pxPerSec: 10 },
    viewWidth: 800,
    following: true,
    analyzing: null,
    paletteLibrary: [],
    stemsBusy: null,
    stemsMissing: 0,
    engineChoice: ((): EngineChoice => {
      const v = localStorage.getItem(ENGINE_KEY);
      return v === 'buffer' || v === 'media' ? v : 'auto';
    })(),
    engineKind: 'buffer',
    showStems: localStorage.getItem('cuesketch.showStems') !== 'off',
    fileLink: null,
    fileLinkFor: null,
    recentFiles: [],
    saving: false,
    autoFile: localStorage.getItem('cuesketch.autoFile') !== 'off',
    autoFileState: {},
    activeLayer: null,
    openSpan: null,
    lastMarked: null,
    labelFocus: null,
    snap: ((localStorage.getItem(SNAP_KEY) as SnapMode | null) ?? 'beat'),

    setActiveLayer(id) {
      set({ activeLayer: id });
      const pid = get().project?.id;
      if (pid) localStorage.setItem(`cuesketch.layer.${pid}`, id ?? '');
    },

    // ── Looks ────────────────────────────────────────────────────────
    lookTargets() {
      const { project: p, selected, selection } = get();
      if (!p?.sections.length) return [];
      if (selected?.kind === 'section') return [selected.id];
      if (selection && selection.end - selection.start > 0.05)
        return p.sections.filter((x) => x.end > selection.start + 0.01 && x.start < selection.end - 0.01).map((x) => x.id);
      const at = sectionAt(p.sections, engine.time);
      return at ? [at.id] : [];
    },

    applyPalette(pal) {
      const { project: p, selected } = get();
      if (!p) return;
      if (selected?.kind === 'marker') {
        get().edit((q) => updateMarker(pal ? ensurePalette(q, pal) : q, selected.id, { paletteId: pal?.id }));
        return;
      }
      // The palette lane: the selected stretch, else every stretch in the A–B selection, else the one playing.
      const { selection } = get();
      const lane = looksOf(p);
      let ids: string[];
      if (selected?.kind === 'look') ids = [selected.id];
      else if (selection && selection.end - selection.start > 0.05)
        ids = lane.filter((r, i) => (lane[i + 1]?.start ?? Infinity) > selection.start + 0.01 && r.start < selection.end - 0.01).map((r) => r.id);
      else ids = [lookRegionAt(p, engine.time).region.id];
      get().edit((q) => setLookPalette(pal ? ensurePalette(q, pal) : q, ids, pal?.id));
    },

    setAutoFile(on) {
      localStorage.setItem('cuesketch.autoFile', on ? 'on' : 'off');
      set({ autoFile: on, autoFileState: {} });
      if (on && fileDirty) scheduleFileSave(0);
    },

    splitPalette(t = engine.time) {
      const p = get().project;
      if (!p) return;
      let id = '';
      get().edit((q) => {
        const r = splitLook(q, t);
        id = r.id;
        return r.project;
      });
      set({ selected: { kind: 'look', id } });
    },

    quickPalette(n) {
      const pal = get().project?.palettes[n - 1];
      if (pal) get().applyPalette(pal);
    },

    async loadPaletteLibrary() {
      set({ paletteLibrary: (await getMeta<Palette[]>('paletteLibrary')) ?? [] });
    },

    async saveToLibrary(pal) {
      const lib = get().paletteLibrary.filter((x) => x.id !== pal.id);
      const next = [...lib, { ...pal, source: pal.source === 'preset' ? 'manual' : pal.source }];
      set({ paletteLibrary: next });
      await setMeta('paletteLibrary', next);
    },

    async removeFromLibrary(id) {
      const next = get().paletteLibrary.filter((x) => x.id !== id);
      set({ paletteLibrary: next });
      await setMeta('paletteLibrary', next);
    },

    // ── Analysis ─────────────────────────────────────────────────────
    analyze(auto = false) {
      const p = get().project;
      if (!p || !currentBuffer || job) return;
      if (auto && skipAuto.has(p.songId)) return;
      const pid = p.songId;
      set({ analyzing: { stage: 'Starting', fraction: 0 } });
      setInflight(`analysis:${pid}`);
      job = runAnalysis(currentBuffer, beatsPerBar(p.timeSignature), (stage, fraction) => set({ analyzing: { stage, fraction } }));
      job.promise.then(
        (r) => {
          job = null;
          setInflight(null);
          set({ analyzing: null });
          if (get().project?.songId !== pid) return;
          get().edit((q) => applyAnalysis(q, r, duration()));
          const n = get().project?.sections.filter((x) => !x.accepted).length ?? 0;
          set({ notice: `Analysed in ${(r.ms / 1000).toFixed(1)} s: ${r.bpm || '?'} BPM${r.key ? `, key ${r.key}` : ''}${n ? `, ${n} suggested sections` : ''}. Check beat 1 and the tempo.` });
        },
        (e: Error) => {
          job = null;
          setInflight(null);
          set({ analyzing: null });
          skipAuto.add(pid);
          if (e.message !== 'cancelled') set({ error: `Analysis failed: ${e.message}` });
        },
      );
    },

    cancelAnalysis() {
      const pid = get().project?.songId;
      if (pid) skipAuto.add(pid);
      job?.cancel();
    },

    setTempo(how) {
      get().edit((p) => {
        const a = p.analysis;
        if (!a) return p;
        const beats = retempo(a.beats, how, p.downbeatOffset);
        const f = { half: 0.5, double: 2, third: 1 / 3, triple: 3 }[how];
        return withDownbeats({ ...p, analysis: { ...a, beats, bpm: Math.round(a.bpm * f * 10) / 10 } });
      });
    },

    setBeatOne(t) {
      get().edit((p) => {
        const a = p.analysis;
        if (!a?.beats.length) return p;
        const at = a.beats[nearestBeat(a.beats, t ?? engine.time)]!;
        return withDownbeats({ ...p, downbeatOffset: at });
      });
    },

    setTimeSignature(ts) {
      get().edit((p) => withDownbeats({ ...p, timeSignature: ts }));
    },

    nudgeGrid(dt) {
      get().edit((p) => {
        const a = p.analysis;
        if (!a) return p;
        return withDownbeats({ ...p, downbeatOffset: p.downbeatOffset + dt, analysis: { ...a, beats: shiftGrid(a.beats, dt) } });
      }, 'nudge-grid');
    },

    applyTapGrid(bpm, first) {
      get().edit((p) => {
        const beats = uniformGrid(bpm, first, duration());
        const prev = p.analysis;
        const analysis: Analysis = {
          engine: 'manual',
          bpm,
          bpmConfidence: 1,
          key: prev?.key,
          beats,
          energy: prev?.energy ?? { hopSec: 0.1, values: [] },
          suggestedSections: prev?.suggestedSections,
        };
        return withDownbeats({ ...p, downbeatOffset: first, analysis });
      });
    },

    async importAllin1(file) {
      try {
        const r = parseAllin1(JSON.parse(await file.text()));
        const p = get().project;
        if (!p) return;
        const hasOwn = p.sections.some((x) => x.accepted);
        const replace = !hasOwn || confirm('Replace your sections with the ones from this allin1 file? (Undo can bring yours back.)');
        get().edit((q) => {
          const prev = q.analysis;
          const suggested = suggestionSections(r.segments, duration());
          const beatOne = r.downbeats[0] ?? r.beats[0] ?? 0;
          const next: Project = {
            ...q,
            downbeatOffset: beatOne,
            analysis: {
              engine: 'allin1',
              bpm: r.bpm,
              bpmConfidence: 1,
              key: prev?.key,
              beats: r.beats,
              energy: prev?.energy ?? { hopSec: 0.1, values: [] },
              suggestedSections: suggested,
            },
            sections: replace ? suggested : q.sections,
          };
          return withDownbeats(next);
        });
        set({ notice: `Imported allin1: ${r.bpm} BPM, ${r.segments.length} sections. They're dashed until you accept them.` });
      } catch (e) {
        set({ error: msg(e) });
      }
    },

    applySuggestions() {
      get().edit((p) => {
        const sug = p.analysis?.suggestedSections;
        if (!sug?.length) return p;
        return { ...p, sections: sug.map((x) => ({ ...x })) };
      });
    },

    acceptAllSections() {
      get().edit(acceptAll);
    },

    setSnap(mode) {
      localStorage.setItem(SNAP_KEY, mode);
      set({ snap: mode });
    },

    snapT(t, what, bypass = false) {
      const { snap, project } = get();
      if (bypass || snap === 'off' || !project) return t;
      if (what === 'edge' && snap === 'section') return t;
      return snapTime(t, snap, { beats: project.analysis?.beats, downbeats: project.analysis?.downbeats, sections: project.sections });
    },

    // ── Projects ──────────────────────────────────────────────────────
    async refreshFiles() {
      const id = get().doc?.id ?? null;
      const link = id ? await files.getLink(id) : undefined;
      set({
        fileLink: link ? { name: link.name, savedAt: link.savedAt, ...(link.folder ? { folder: link.folder } : {}) } : null,
        fileLinkFor: id,
        recentFiles: files.canLinkFiles() ? await files.recentFiles() : [],
      });
    },

    async save(how = 'save') {
      await flush();
      const doc = get().doc;
      if (!doc) return 'cancelled';
      if (!files.canLinkFiles()) return 'share';
      set({ saving: true, error: null });
      try {
        let link: files.FileLink | null = null;
        if (how === 'save') link = (await files.saveLinked(doc)) ?? (await files.saveAs(doc));
        else if (how === 'saveAs') link = await files.saveAs(doc);
        else link = await files.saveToFolder(doc, how === 'chooseFolder');
        if (!link) return 'cancelled';
        fileDirty = false;
        lastFileWrite = Date.now();
        await markBackedUp(doc.id, link.savedAt);
        set({ lastBackupAt: link.savedAt, notice: `Saved to ${link.folder ? `${link.folder}/` : ''}${link.name}.` });
        await get().refreshFiles();
        void get().refreshLibrary();
        return 'saved';
      } catch (e) {
        set({ error: `Couldn't save the file: ${msg(e)}` });
        return 'cancelled';
      } finally {
        set({ saving: false });
      }
    },

    async openFile() {
      const picked = await files.pickProjectFile().catch((e) => {
        set({ error: msg(e) });
        return null;
      });
      if (!picked) return;
      const id = await openProjectFromFile(picked.file);
      const doc = get().doc;
      if (id && doc?.id === id) {
        await files.linkOpened(doc, picked.handle);
        await get().refreshFiles();
      }
    },

    async openRecent(i) {
      const r = get().recentFiles[i];
      if (!r) return;
      try {
        const file = await files.readRecent(r);
        const id = await openProjectFromFile(file);
        const doc = get().doc;
        if (id && doc?.id === id) {
          await files.linkOpened(doc, r.handle);
          await get().refreshFiles();
        }
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async forgetRecent(i) {
      await files.forgetRecent(i);
      await get().refreshFiles();
    },

    async importAudio(file) {
      await flush();
      try {
        const { asset, buffer, song } = await loadAudio(file, true);
        const doc = named(newProjectDoc(asset));
        await saveProject(doc);
        await filed(doc.id);
        attach(doc, doc.currentSongId, buffer, song, null);
        void get().refreshLibrary();
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async addSongs(files) {
      if (!files.length) return;
      if (!get().doc) {
        await get().importAudio(files[0]!);
        files = files.slice(1);
        if (!files.length) return;
      }
      await flush();
      let firstNew: { id: string; buffer: AudioBuffer; song: Song } | null = null;
      for (const file of files) {
        try {
          const r = await loadAudio(file, true);
          const sd = newSong(r.asset);
          const cur = get().doc!;
          const doc = { ...cur, songs: [...cur.songs, sd], updatedAt: new Date().toISOString() };
          await saveProject(doc);
          set({ doc });
          firstNew ??= { id: sd.id, buffer: r.buffer, song: r.song };
        } catch (e) {
          set({ error: msg(e) });
        }
      }
      set({ loading: null });
      if (firstNew) {
        attach(get().doc!, firstNew.id, firstNew.buffer, firstNew.song, get().lastBackupAt);
        const n = files.length;
        set({ notice: n > 1 ? `Added ${n} songs to “${get().doc!.title}”.` : `Added to “${get().doc!.title}”.` });
      }
      void get().refreshLibrary();
    },

    async openSong(songId) {
      const d = get().doc;
      if (!d || get().project?.songId === songId || get().loading) return;
      await flush();
      try {
        await openSongOf(get().doc!, songId, get().lastBackupAt);
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async removeSong(songId) {
      const d = get().doc;
      if (!d || d.songs.length < 2) return;
      await flush();
      const i = d.songs.findIndex((x) => x.id === songId);
      const gone = d.songs[i];
      if (!gone) return;
      const doc: ProjectDoc = { ...d, songs: d.songs.filter((x) => x.id !== songId), updatedAt: new Date().toISOString() };
      await saveProject(doc);
      if (get().project?.songId === songId) {
        const next = doc.songs[Math.min(i, doc.songs.length - 1)]!;
        await openSongOf(doc, next.id, get().lastBackupAt);
      } else set({ doc });
      await collectAudio(projectAssets({ ...d, songs: [gone] }));
      void get().refreshLibrary();
    },

    moveSong(songId, dir) {
      const d = get().doc;
      if (!d) return;
      const i = d.songs.findIndex((x) => x.id === songId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.songs.length) return;
      const songs = [...d.songs];
      [songs[i], songs[j]] = [songs[j]!, songs[i]!];
      set({ doc: { ...d, songs, updatedAt: new Date().toISOString() } });
      scheduleSave();
    },

    renameProject(title) {
      get().edit((p) => ({ ...p, projectTitle: title }), 'projectTitle');
    },

    async relinkAudio(file) {
      const p = get().project;
      if (!p) return;
      try {
        const { asset, buffer, song } = await loadAudio(file, true, p.audio.mix?.sha256);
        const next = { ...p, audio: { ...p.audio, mix: asset }, updatedAt: new Date().toISOString() };
        const doc = mergeView(get().doc!, next);
        await saveProject(doc);
        attach(doc, next.songId, buffer, song, get().lastBackupAt);
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async openProject(id, songId) {
      if (get().doc?.id === id && !get().loading) {
        if (songId) await get().openSong(songId);
        return;
      }
      await flush();
      try {
        const row = await getProject(id);
        if (!row) throw new Error('That project no longer exists.');
        if (row.trashedAt) await placeProject(id, { trashedAt: null }); // opening it takes it out of the Trash
        const doc = docOf(row);
        await openSongOf(doc, songId ?? doc.currentSongId, row.lastBackupAt ?? null);
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async restoreLast() {
      if (crashNotice) set({ notice: crashNotice });
      crashNotice = null;
      if (skipRestore) return;
      if (get().project || get().loading) return;
      const id = await getMeta<string>('lastProjectId');
      const last = id ? await getProject(id) : undefined;
      if (last && !last.trashedAt) return get().openProject(last.id);
      // Carry over the song from Phase 1, which had no projects.
      const old = localStorage.getItem(OLD_LAST_SONG);
      if (old) {
        localStorage.removeItem(OLD_LAST_SONG);
        try {
          const asset = JSON.parse(old) as AssetRef;
          if (await readFile(audioPath(asset))) {
            const doc = newProjectDoc(asset);
            await saveProject(doc);
            return get().openProject(doc.id);
          }
        } catch {
          /* ignore */
        }
      }
    },

    async refreshLibrary() {
      // Projects in the Trash for more than 30 days go for good.
      const all = await listProjects();
      const cutoff = Date.now() - TRASH_DAYS * 86400e3;
      const old = all.filter((r) => r.trashedAt && Date.parse(r.trashedAt) < cutoff);
      for (const r of old) await deleteProject(r.id);
      set({ library: old.length ? all.filter((r) => !old.includes(r)) : all, folders: await getFolders() });
    },

    setNewProjectPrefs(p) {
      newPrefs = p;
    },

    async renameProjectById(id, title) {
      const t = title.trim();
      if (!t) return;
      if (get().doc?.id === id) {
        get().renameProject(t);
        get().endGesture();
        await flush();
      } else {
        const row = await getProject(id);
        if (!row) return;
        await saveProject({ ...docOf(row), title: t, updatedAt: new Date().toISOString() });
      }
      await get().refreshLibrary();
    },

    async moveProjects(ids, folderId) {
      for (const id of ids) await placeProject(id, { folderId });
      await get().refreshLibrary();
    },

    async trashProjects(ids) {
      await flush();
      if (get().doc && ids.includes(get().doc!.id)) closeProject();
      const at = new Date().toISOString();
      for (const id of ids) await placeProject(id, { trashedAt: at });
      await get().refreshLibrary();
    },

    async restoreProjects(ids) {
      const folders = new Set(get().folders.map((f) => f.id));
      for (const id of ids) {
        const r = get().library.find((x) => x.id === id);
        await placeProject(id, { trashedAt: null, ...(r?.folderId && !folders.has(r.folderId) ? { folderId: null } : {}) });
      }
      await get().refreshLibrary();
    },

    async emptyTrash() {
      for (const r of get().library.filter((x) => x.trashedAt)) await deleteProject(r.id);
      await get().refreshLibrary();
    },

    async createFolder(name) {
      const f: Folder = { id: uid(), name: name.trim() || 'New folder' };
      await setFolders([...(await getFolders()), f]);
      await get().refreshLibrary();
      return f.id;
    },

    async renameFolder(id, name) {
      if (!name.trim()) return;
      await setFolders((await getFolders()).map((f) => (f.id === id ? { ...f, name: name.trim() } : f)));
      await get().refreshLibrary();
    },

    async deleteFolder(id) {
      // Its projects stay, just not in a folder any more.
      for (const r of get().library.filter((x) => x.folderId === id)) await placeProject(r.id, { folderId: null });
      await setFolders((await getFolders()).filter((f) => f.id !== id));
      await get().refreshLibrary();
    },

    async duplicateProject(id) {
      await flush();
      const row = await getProject(id);
      if (!row) return;
      const now = new Date().toISOString();
      const src = docOf(row);
      const copy: ProjectDoc = { ...structuredClone(src), id: uid(), title: `${src.title} (copy)`, createdAt: now, updatedAt: now };
      await saveProject(copy);
      await get().refreshLibrary();
      set({ notice: `Duplicated as “${copy.title}”.` });
    },

    async removeProject(id) {
      if (get().project?.id === id) closeProject();
      await deleteProject(id);
      await get().refreshLibrary();
    },

    async importProject(file) {
      await flush();
      set({ loading: { name: file.name, stage: 'reading' }, error: null });
      try {
        const { project, missing } = await importProjectFile(file);
        let p = project;
        const existing = await getProject(p.id);
        if (existing) {
          const replace = confirm(
            `“${existing.title}” is already on this device. Replace it with the imported version?\n\n` +
              'OK replaces it. Cancel keeps both, importing this as a copy.',
          );
          if (!replace) p = { ...p, id: uid(), title: `${p.title} (imported)` };
        }
        await saveProject(p);
        await get().refreshLibrary();
        set({ loading: null });
        await get().openProject(p.id);
        if (missing)
          set({
            notice:
              project.songs.length > 1
                ? `Imported. ${missing} of ${project.songs.length} songs need their audio re-linked (open each one to do it).`
                : 'Plan imported. Re-link the audio file to hear it.',
          });
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async buildBackup(kind, id) {
      await flush();
      const row = id && id !== get().project?.id ? await getProject(id) : undefined;
      const p = row ? docOf(row) : get().doc;
      if (!p) throw new Error('No project to export.');
      return kind === 'bundle' ? exportBundle(p) : exportPlan(p);
    },

    async backupSaved(id) {
      const pid = id ?? get().project?.id;
      if (!pid) return;
      const at = new Date().toISOString();
      await markBackedUp(pid, at);
      if (pid === get().project?.id) set({ lastBackupAt: at });
      void get().refreshLibrary();
    },

    // ── Editing ───────────────────────────────────────────────────────
    edit(fn, coalesce) {
      const prev = get().project;
      if (!prev) return;
      const next = fn(prev);
      if (next === prev) return;
      const merge = coalesce !== undefined && coalesce === coalesceKey;
      coalesceKey = coalesce ?? null;
      const project = { ...next, updatedAt: new Date().toISOString() };
      set({
        project,
        doc: mergeView(get().doc!, project),
        past: merge ? get().past : [...get().past, prev].slice(-HISTORY_LIMIT),
        future: [],
      });
      scheduleSave();
    },

    endGesture() {
      coalesceKey = null;
    },

    undo() {
      const { past, project, future } = get();
      const prev = past.at(-1);
      if (!prev || !project) return;
      coalesceKey = null;
      set({ lastMarked: null, project: prev, doc: mergeView(get().doc!, prev), past: past.slice(0, -1), future: [project, ...future], selected: keepSel(prev, get().selected) });
      scheduleSave();
      afterAudioChange(project, prev);
    },

    redo() {
      const { past, project, future } = get();
      const next = future[0];
      if (!next || !project) return;
      coalesceKey = null;
      set({ lastMarked: null, project: next, doc: mergeView(get().doc!, next), past: [...past, project], future: future.slice(1), selected: keepSel(next, get().selected) });
      scheduleSave();
      afterAudioChange(project, next);
    },

    select(sel) {
      const lm = get().lastMarked;
      set({ selected: sel, ...(lm && (sel?.kind !== 'marker' || sel.id !== lm) ? { lastMarked: null } : {}) });
    },

    splitAtPlayhead() {
      const p = get().project;
      if (!p) return;
      const { project, id } = splitAt(p, get().snapT(engine.time, 'edge'), duration());
      if (!id) return;
      get().edit(() => project);
      set({ selected: { kind: 'section', id } });
    },

    mark(at, kind) {
      const p = get().project;
      if (!p) return;
      let t = at ?? engine.time;
      // Compensate for how late the tap lands after the sound, in song time.
      if (engine.playing) t -= (get().latencyMs / 1000) * engine.rate;
      const layer = p.layers.find((l) => l.id === get().activeLayer);
      const k = kind ?? layer?.kind ?? 'hit';
      // The second Mark ends an open effect span.
      const open = get().openSpan;
      const span = open ? p.markers.find((m) => m.id === open) : undefined;
      if (span) {
        get().edit((q) => updateMarker(q, span.id, { duration: Math.max(0.1, t - span.time) }));
        set({ openSpan: null, lastMarked: span.id, ...(engine.playing ? {} : { selected: { kind: 'marker', id: span.id } }) });
        return;
      }
      if (k === 'fx') {
        // Playing: start a span; the next Mark (or pausing) ends it. Paused: drop a one-bar span to adjust.
        const bar = p.analysis?.bpm ? (60 / p.analysis.bpm) * beatsPerBar(p.timeSignature) : 2;
        const r = addMarker(p, t, 'fx', duration());
        const len = engine.playing ? 0.1 : Math.min(bar, Math.max(0.1, duration() - t));
        get().edit(() => {
          const q = updateMarker(r.project, r.id, { duration: len, ...(layer ? { layerId: layer.id } : {}) });
          return layer ? updateLayer(q, layer.id, { hidden: false }) : q;
        });
        if (engine.playing) set({ openSpan: r.id, lastMarked: r.id });
        else set({ selected: { kind: 'marker', id: r.id }, lastMarked: r.id });
        return;
      }
      const r = addMarker(p, t, k, duration());
      get().edit(() => (layer ? updateLayer(updateMarker(r.project, r.id, { layerId: layer.id }), layer.id, { hidden: false }) : r.project));
      // While playing, don't steal focus from tapping; when paused, select it for editing.
      set({ lastMarked: r.id, ...(engine.playing ? {} : { selected: { kind: 'marker', id: r.id } }) });
    },

    typeLabel(text) {
      const { project: p, lastMarked: id } = get();
      const m = id ? p?.markers.find((x) => x.id === id) : undefined;
      if (!m) {
        if (id) set({ lastMarked: null });
        return false;
      }
      get().edit((q) => updateMarker(q, m.id, { label: m.label + text }), `label${m.id}`);
      set({ selected: { kind: 'marker', id: m.id }, labelFocus: m.id, lastMarked: null });
      return true;
    },

    forgetMarked() {
      if (get().lastMarked) set({ lastMarked: null });
    },

    jumpMarker(dir) {
      const p = get().project;
      if (!p) return;
      const list = visibleMarkers(p);
      const m = dir > 0 ? nextMarker(list, engine.time) : prevMarker(list, engine.time);
      if (m) {
        get().seek(m.time);
        set({ selected: { kind: 'marker', id: m.id } });
      }
    },

    mixBuffer() {
      return currentBuffer;
    },

    async addStems(fileList, source = 'upload') {
      if (!fileList.length) return;
      const p0 = get().project;
      if (!p0 || !p0.audio.mix) return get().importStems(fileList);
      await flush();
      const added: Stem[] = [];
      const warn: string[] = [];
      for (const [i, file] of fileList.entries()) {
        set({ stemsBusy: `Adding stems: ${file.name} (${i + 1} of ${fileList.length})` });
        try {
          added.push((await readStem(file, p0.title, source === 'in-app' ? undefined : p0.audio.mix, warn, source)).stem);
        } catch (e) {
          warn.push(msg(e));
        }
      }
      set({ stemsBusy: null });
      if (!added.length) return void set({ error: warn.join(' ') || 'No stems added.' });
      if (get().project?.songId !== p0.songId) return;
      get().edit((p) => ({ ...p, audio: { ...p.audio, stems: [...p.audio.stems, ...added], mixChannel: p.audio.mixChannel ?? { ...DEFAULT_MIX_CHANNEL, muted: true } } }));
      await flush();
      set({ notice: `Added ${added.length} stem${added.length > 1 ? 's' : ''}. The full mix is muted while stems play; turn it back on in the mixer.${warn.length ? ' ' + warn.join(' ') : ''}` });
      await loadStems(get().project!);
    },

    async importStems(fileList, asNewSong) {
      if (!fileList.length) return;
      await flush();
      const title = commonTitle(fileList.map((f) => f.name));
      const stems: Stem[] = [];
      const warn: string[] = [];
      let sum: StemSum | null = null;
      let ref: AssetRef | undefined;
      for (const [i, file] of fileList.entries()) {
        set({ stemsBusy: `Reading stems: ${file.name} (${i + 1} of ${fileList.length})`, error: null });
        try {
          const r = await readStem(file, title, ref, warn);
          // The first stem sets the length and sample rate of the mix made from them.
          ref ??= r.stem.asset;
          sum ??= new StemSum(r.buffer.sampleRate, r.buffer.duration);
          if (r.buffer.sampleRate === sum.sampleRate) sum.add(Array.from({ length: r.buffer.numberOfChannels }, (_, c) => r.buffer.getChannelData(c)));
          stems.push(r.stem);
        } catch (e) {
          warn.push(msg(e));
        }
      }
      if (!sum || !stems.length) return void set({ stemsBusy: null, error: warn.join(' ') || 'No stems added.' });
      set({ stemsBusy: 'Making a mix from the stems…' });
      await nextFrame();
      const mixFile = new File([sum.toWav()], `${title} (mix of stems).wav`, { type: 'audio/wav' });
      sum = null;
      try {
        const { asset, buffer, song } = await loadAudio(mixFile, true);
        const sd = newSong(asset, title);
        sd.audio = { mix: asset, stems, mixFromStems: true, mixChannel: { ...DEFAULT_MIX_CHANNEL, muted: true } };
        let doc: ProjectDoc;
        const cur = get().doc;
        if (asNewSong && cur) doc = { ...cur, songs: [...cur.songs, sd], updatedAt: new Date().toISOString() };
        else {
          doc = named(newProjectDoc(undefined, title));
          doc = { ...doc, songs: [sd], currentSongId: sd.id };
        }
        await saveProject(doc);
        if (!(asNewSong && cur)) await filed(doc.id);
        attach(doc, sd.id, buffer, song, asNewSong ? get().lastBackupAt : null);
        void get().refreshLibrary();
        set({ notice: `Made “${title}” from ${stems.length} stems, with a mix of them for the waveform and analysis.${warn.length ? ' ' + warn.join(' ') : ''}` });
      } catch (e) {
        set({ loading: null, error: msg(e) });
      } finally {
        set({ stemsBusy: null });
      }
    },

    removeStem(id) {
      const p = get().project;
      if (!p) return;
      get().edit((q) => {
        const stems = q.audio.stems.filter((s) => s.id !== id);
        return { ...q, audio: { ...q.audio, stems, ...(stems.length ? {} : { mixChannel: { ...DEFAULT_MIX_CHANNEL } }) } };
      });
      void loadStems(get().project!);
    },

    // The full mix and the stems are either/or (they'd double up): turning one on turns the other off.
    setStem(id, patch) {
      mutateAudio((a) => {
        const stems = a.stems.map((s) => (s.id === id ? { ...s, ...patch } : s));
        const mix = a.mixChannel ?? { ...DEFAULT_MIX_CHANNEL, muted: a.stems.length > 0 };
        const stemOn = patch.muted === false || patch.solo === true;
        return { ...a, stems, mixChannel: stemOn ? { ...mix, muted: true, solo: false } : mix };
      });
    },

    setMixChannel(patch) {
      mutateAudio((a) => {
        const mix = { ...(a.mixChannel ?? { ...DEFAULT_MIX_CHANNEL, muted: a.stems.length > 0 }), ...patch };
        const mixOn = patch.muted === false || patch.solo === true;
        return {
          ...a,
          mixChannel: mixOn ? { ...mix, muted: false } : mix,
          stems: mixOn ? a.stems.map((s) => ({ ...s, muted: true, solo: false })) : a.stems,
        };
      });
    },

    toggleTrack(id) {
      const p = get().project;
      if (!p) return;
      const on = !!mixerGains(p.audio)[id];
      if (id === 'mix') return get().setMixChannel(on ? { muted: true, solo: false } : { muted: false, solo: false });
      if (on) return get().setStem(id, { muted: true, solo: false });
      // Turning a stem on clears any solo, so it is actually heard.
      mutateAudio((a) => ({ ...a, stems: a.stems.map((s) => (s.solo ? { ...s, solo: false } : s)) }));
      get().setStem(id, { muted: false });
    },

    listenFor(kinds) {
      mutateAudio((a) => ({
        ...a,
        mixChannel: { ...(a.mixChannel ?? DEFAULT_MIX_CHANNEL), muted: true, solo: false },
        // "Everything" turns every stem on; a preset solos its stems.
        stems: a.stems.map((s) => ({ ...s, solo: !!kinds && kinds.includes(s.kind), ...(kinds ? {} : { muted: false }) })),
      }));
    },

    suggestHits(stemId, times) {
      const p = get().project;
      const st = p?.audio.stems.find((s) => s.id === stemId);
      if (!p || !st || !times.length) return 0;
      const name = `${st.label} hits`;
      let q = p;
      let layer = q.layers.find((l) => l.name === name);
      if (!layer) {
        layer = { id: uid(), name, color: st.color, kind: 'hit' };
        q = { ...q, layers: [...q.layers, layer] };
      }
      const lid = layer.id;
      const have = q.markers.filter((m) => m.layerId === lid).map((m) => m.time);
      let n = 0;
      for (const t of times) {
        if (have.some((h) => Math.abs(h - t) < 0.06)) continue;
        const r = addMarker(q, t, 'hit', duration());
        q = updateMarker(r.project, r.id, { layerId: lid });
        n++;
      }
      q = updateLayer(q, lid, { hidden: false });
      if (n) get().edit(() => q);
      return n;
    },

    setEngineChoice(c) {
      localStorage.setItem(ENGINE_KEY, c);
      set({ engineChoice: c });
      const p = get().project;
      if (p?.audio.stems.length) void loadStems(p);
    },

    setShowStems(on) {
      localStorage.setItem('cuesketch.showStems', on ? 'on' : 'off');
      set({ showStems: on });
    },

    loopRange(start, end) {
      set({ selection: { start, end }, loopOn: true });
      engine.setLoop({ start, end });
      get().seek(start);
    },

    deleteSelected() {
      const sel = get().selected;
      if (!sel) return;
      get().edit((p) => (sel.kind === 'marker' ? deleteMarker(p, sel.id) : sel.kind === 'look' ? removeLook(p, sel.id) : deleteSection(p, sel.id)));
      set({ selected: null });
    },

    setLatency(ms) {
      localStorage.setItem(LATENCY_KEY, String(Math.round(ms)));
      set({ latencyMs: Math.round(ms) });
    },

    // ── Transport & view ─────────────────────────────────────────────
    async togglePlay() {
      if (engine.playing) engine.pause();
      else await engine.play();
    },

    seek(t) {
      engine.seek(t);
      const { view, viewWidth } = get();
      set({ following: true, view: followView(view, engine.time, viewWidth, duration()) });
    },

    skip(dt) {
      engine.seek(engine.time + dt);
    },

    setSelection(sel) {
      const s = sel && sel.end - sel.start >= 0.05 ? sel : null;
      set({ selection: s, loopOn: s ? get().loopOn : false });
      engine.setLoop(s && get().loopOn ? s : null);
    },

    setLoopPoint(which) {
      const t = engine.time;
      const cur = get().selection;
      let sel: LoopRange;
      if (which === 'start') sel = { start: t, end: cur && cur.end > t + 0.05 ? cur.end : Math.min(duration(), t + 4) };
      else sel = { start: cur && cur.start < t - 0.05 ? cur.start : Math.max(0, t - 4), end: t };
      get().setSelection(sel);
    },

    toggleLoop() {
      const { selection, loopOn } = get();
      if (!selection) return;
      set({ loopOn: !loopOn });
      engine.setLoop(!loopOn ? selection : null);
    },

    setRate(r) {
      engine.setRate(r);
      set({ rate: engine.rate });
    },

    setViewWidth(w) {
      const { view, viewWidth } = get();
      const d = duration();
      const wasFit = d > 0 && Math.abs(view.pxPerSec - viewWidth / d) < 1e-6;
      set({ viewWidth: w, view: wasFit ? fitView(w, d) : clampView(view, w, d) });
    },

    setView(v, manual = false) {
      set({ view: clampView(v, get().viewWidth, duration()), ...(manual && engine.playing ? { following: false } : {}) });
    },

    zoom(factor, focalX) {
      const { view, viewWidth } = get();
      const px = (engine.time - view.start) * view.pxPerSec;
      const fx = focalX ?? (px >= 0 && px <= viewWidth ? px : viewWidth / 2);
      set({ view: zoomAt(view, factor, fx, viewWidth, duration()) });
    },

    fit() {
      set({ view: fitView(get().viewWidth, duration()) });
    },

    setFollowing(on) {
      set({ following: on });
    },

    tick(t) {
      const { following, view, viewWidth } = get();
      if (!following || !engine.playing) return;
      const v = followView(view, t, viewWidth, duration());
      if (v !== view) set({ view: v });
    },

    dismissError: () => set({ error: null }),
    dismissNotice: () => set({ notice: null }),
  };
});

function keepSel(p: Project, sel: Selected): Selected {
  if (!sel) return null;
  const list = sel.kind === 'section' ? p.sections : sel.kind === 'look' ? looksOf(p) : p.markers;
  return list.some((x) => x.id === sel.id) ? sel : null;
}

/** Whether the "back up" nudge should show: edited since the last backup, and that was over a day ago (or never). */
export function needsBackup(p: Project | null, lastBackupAt: string | null): boolean {
  if (!p || (p.sections.length === 0 && p.markers.length === 0)) return false;
  if (!lastBackupAt) return true;
  return p.updatedAt > lastBackupAt && Date.now() - Date.parse(lastBackupAt) > 24 * 3600 * 1000;
}

// Read-only handle for the Playwright tests and on-device debugging.
(globalThis as { __store?: typeof useStore }).__store = useStore;

/** Fold a fresh analysis into a project. Sections are filled with suggestions only if there are none yet. */
export function applyAnalysis(p: Project, r: AnalysisResult, duration: number): Project {
  const suggested = suggestionSections(r.sections, duration);
  const beatOne = r.beats[r.downbeatIndex] ?? 0;
  const analysis: Analysis = {
    engine: r.engine,
    bpm: r.bpm,
    bpmConfidence: r.bpmConfidence,
    key: r.key,
    beats: r.beats,
    downbeats: downbeatsFrom(r.beats, beatOne, beatsPerBar(p.timeSignature)),
    energy: r.energy,
    suggestedSections: suggested,
  };
  return { ...p, downbeatOffset: beatOne, analysis, sections: p.sections.length ? p.sections : suggested };
}
