import { create } from 'zustand';
import { engine } from './audio/AudioEngine';
import type { LoopRange } from './audio/clock';
import { computePeaks, decodePeaks, encodePeaks, type Peaks } from './audio/peaks';
import { addMarker, deleteMarker, deleteSection, nextMarker, prevMarker, splitAt } from './model/ops';
import { migrate, newProject, uid } from './model/project';
import type { MarkerKind, Project } from './model/types';
import { audioPath, extOf, peaksPath, readFile, sha256, writeFile, type AssetRef } from './storage/assets';
import { exportBundle, exportPlan, importProjectFile } from './storage/bundle';
import { deleteProject, getMeta, getProject, listProjects, markBackedUp, saveProject, setMeta, type ProjectRow } from './storage/db';
import { clampView, fitView, follow as followView, zoomAt, type View } from './timeline/view';

export type Song = { asset: AssetRef; peaks: Peaks; peaksFrom: 'cache' | 'computed' };
export type LoadStage = 'reading' | 'decoding' | 'waveform' | 'saving';
export type Selected = { kind: 'section' | 'marker'; id: string } | null;

const HISTORY_LIMIT = 300;
const LATENCY_KEY = 'cuesketch.tapLatencyMs';
const OLD_LAST_SONG = 'cuesketch.lastSong'; // Phase 1

type State = {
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
  latencyMs: number;
  playing: boolean;
  selection: LoopRange | null;
  loopOn: boolean;
  rate: number;
  view: View;
  viewWidth: number;
  following: boolean;
};

type Actions = {
  importAudio(file: File): Promise<void>;
  relinkAudio(file: File): Promise<void>;
  openProject(id: string): Promise<void>;
  restoreLast(): Promise<void>;
  refreshLibrary(): Promise<void>;
  duplicateProject(id: string): Promise<void>;
  removeProject(id: string): Promise<void>;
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
  loopRange(start: number, end: number): void;
  deleteSelected(): void;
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
  });

  // ── Autosave ──────────────────────────────────────────────────────────
  let saveTimer = 0;
  let coalesceKey: string | null = null;
  async function flush() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const p = get().project;
    if (p) await saveProject(p).catch((e) => set({ error: `Couldn't save: ${msg(e)}` }));
  }
  function scheduleSave() {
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

  function attach(project: Project, buffer: AudioBuffer | null, song: Song | null, lastBackupAt: string | null) {
    engine.pause();
    if (buffer) engine.load(buffer);
    else engine.unload();
    engine.setRate(get().rate);
    const d = buffer?.duration ?? project.audio.mix?.durationSec ?? 0;
    set({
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
    });
    coalesceKey = null;
    void setMeta('lastProjectId', project.id);
  }

  async function openAudioFor(p: Project): Promise<{ buffer: AudioBuffer | null; song: Song | null }> {
    const mix = p.audio.mix;
    if (!mix) return { buffer: null, song: null };
    const f = await readFile(audioPath(mix));
    if (!f) return { buffer: null, song: null };
    const r = await loadAudio(new File([f], mix.name, { type: mix.mime }), false);
    return { buffer: r.buffer, song: { ...r.song, asset: mix } };
  }

  const duration = () => get().song?.asset.durationSec ?? get().project?.audio.mix?.durationSec ?? 0;

  return {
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
    latencyMs: Number(localStorage.getItem(LATENCY_KEY) ?? 0) || 0,
    playing: false,
    selection: null,
    loopOn: false,
    rate: 1,
    view: { start: 0, pxPerSec: 10 },
    viewWidth: 800,
    following: true,

    // ── Projects ──────────────────────────────────────────────────────
    async importAudio(file) {
      await flush();
      try {
        const { asset, buffer, song } = await loadAudio(file, true);
        const p = newProject(asset);
        await saveProject(p);
        attach(p, buffer, song, null);
        void get().refreshLibrary();
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async relinkAudio(file) {
      const p = get().project;
      if (!p) return;
      try {
        const { asset, buffer, song } = await loadAudio(file, true, p.audio.mix?.sha256);
        const next = { ...p, audio: { ...p.audio, mix: asset }, updatedAt: new Date().toISOString() };
        await saveProject(next);
        attach(next, buffer, song, get().lastBackupAt);
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async openProject(id) {
      if (get().project?.id === id && !get().loading) return;
      await flush();
      try {
        const row = await getProject(id);
        if (!row) throw new Error('That project no longer exists.');
        const p = migrate(row.doc);
        set({ loading: { name: p.title, stage: 'reading' } });
        const { buffer, song } = await openAudioFor(p);
        attach(p, buffer, song, row.lastBackupAt ?? null);
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async restoreLast() {
      if (get().project || get().loading) return;
      const id = await getMeta<string>('lastProjectId');
      if (id && (await getProject(id))) return get().openProject(id);
      // Carry over the song from Phase 1, which had no projects.
      const old = localStorage.getItem(OLD_LAST_SONG);
      if (old) {
        localStorage.removeItem(OLD_LAST_SONG);
        try {
          const asset = JSON.parse(old) as AssetRef;
          if (await readFile(audioPath(asset))) {
            const p = newProject(asset);
            await saveProject(p);
            return get().openProject(p.id);
          }
        } catch {
          /* ignore */
        }
      }
    },

    async refreshLibrary() {
      set({ library: await listProjects() });
    },

    async duplicateProject(id) {
      await flush();
      const row = await getProject(id);
      if (!row) return;
      const now = new Date().toISOString();
      const copy: Project = { ...structuredClone(row.doc), id: uid(), title: `${row.doc.title} (copy)`, createdAt: now, updatedAt: now };
      await saveProject(copy);
      await get().refreshLibrary();
      set({ notice: `Duplicated as “${copy.title}”.` });
    },

    async removeProject(id) {
      if (get().project?.id === id) {
        clearTimeout(saveTimer);
        engine.unload();
        set({ project: null, song: null, audioMissing: false, past: [], future: [], selected: null, selection: null, loopOn: false });
      }
      await deleteProject(id);
      await get().refreshLibrary();
    },

    async importProject(file) {
      await flush();
      set({ loading: { name: file.name, stage: 'reading' }, error: null });
      try {
        const { project, hadAudio } = await importProjectFile(file);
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
        if (!hadAudio && !get().song) set({ notice: 'Plan imported. Re-link the audio file to hear it.' });
      } catch (e) {
        set({ loading: null, error: msg(e) });
      }
    },

    async buildBackup(kind, id) {
      await flush();
      const p = id && id !== get().project?.id ? (await getProject(id))?.doc : get().project;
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
      set({
        project: { ...next, updatedAt: new Date().toISOString() },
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
      set({ project: prev, past: past.slice(0, -1), future: [project, ...future], selected: keepSel(prev, get().selected) });
      scheduleSave();
    },

    redo() {
      const { past, project, future } = get();
      const next = future[0];
      if (!next || !project) return;
      coalesceKey = null;
      set({ project: next, past: [...past, project], future: future.slice(1), selected: keepSel(next, get().selected) });
      scheduleSave();
    },

    select(sel) {
      set({ selected: sel });
    },

    splitAtPlayhead() {
      const p = get().project;
      if (!p) return;
      const { project, id } = splitAt(p, engine.time, duration());
      if (!id) return;
      get().edit(() => project);
      set({ selected: { kind: 'section', id } });
    },

    mark(at, kind = 'hit') {
      const p = get().project;
      if (!p) return;
      let t = at ?? engine.time;
      // Compensate for how late the tap lands after the sound, in song time.
      if (engine.playing) t -= (get().latencyMs / 1000) * engine.rate;
      const r = addMarker(p, t, kind, duration());
      get().edit(() => r.project);
      // While playing, don't steal focus from tapping; when paused, select it for editing.
      if (!engine.playing) set({ selected: { kind: 'marker', id: r.id } });
    },

    jumpMarker(dir) {
      const p = get().project;
      if (!p) return;
      const m = dir > 0 ? nextMarker(p.markers, engine.time) : prevMarker(p.markers, engine.time);
      if (m) {
        get().seek(m.time);
        set({ selected: { kind: 'marker', id: m.id } });
      }
    },

    loopRange(start, end) {
      set({ selection: { start, end }, loopOn: true });
      engine.setLoop({ start, end });
      get().seek(start);
    },

    deleteSelected() {
      const sel = get().selected;
      if (!sel) return;
      get().edit((p) => (sel.kind === 'marker' ? deleteMarker(p, sel.id) : deleteSection(p, sel.id)));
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
  const list = sel.kind === 'section' ? p.sections : p.markers;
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
