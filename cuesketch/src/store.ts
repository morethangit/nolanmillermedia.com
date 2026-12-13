import { create } from 'zustand';
import { engine } from './audio/AudioEngine';
import type { LoopRange } from './audio/clock';
import { computePeaks, decodePeaks, encodePeaks, type Peaks } from './audio/peaks';
import { audioPath, extOf, peaksPath, readFile, sha256, writeFile, type AssetRef } from './storage/assets';
import { clampView, fitView, follow as followView, zoomAt, type View } from './timeline/view';

const LAST_KEY = 'cuesketch.lastSong'; // Phase 1 stand-in until projects arrive in Phase 2

export type Song = { asset: AssetRef; peaks: Peaks; peaksFrom: 'cache' | 'computed' };
export type LoadStage = 'reading' | 'decoding' | 'waveform' | 'saving';

type State = {
  song: Song | null;
  loading: { name: string; stage: LoadStage } | null;
  error: string | null;
  playing: boolean;
  /** A/B selection; looping only when loopOn */
  selection: LoopRange | null;
  loopOn: boolean;
  rate: number;
  view: View;
  viewWidth: number;
  following: boolean;
};

type Actions = {
  importFile(file: File): Promise<void>;
  restoreLast(): Promise<void>;
  closeSong(): void;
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
  /** called every animation frame while playing */
  tick(t: number): void;
  dismissError(): void;
};

export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.wave,.aif,.aiff,.m4a,.aac,.mp4,.flac,.ogg,.opus';

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', wave: 'audio/wav', aif: 'audio/aiff', aiff: 'audio/aiff',
  m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
};

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export const useStore = create<State & Actions>()((set, get) => {
  engine.on((e) => {
    set({ playing: engine.playing });
    if (e === 'play') set({ following: true });
  });

  async function open(file: File, opts: { save: boolean }) {
    const name = file.name;
    engine.pause();
    set({ loading: { name, stage: 'reading' }, error: null });
    try {
      const bytes = await file.arrayBuffer();
      const hash = await sha256(bytes);
      const ext = extOf(name);
      const save = opts.save
        ? writeFile(audioPath({ sha256: hash, name }), file).catch((e) => console.warn('Could not save audio', e))
        : Promise.resolve();

      set({ loading: { name, stage: 'decoding' } });
      let buffer: AudioBuffer;
      try {
        buffer = await engine.decode(bytes); // detaches `bytes`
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
      await save;
      const asset: AssetRef = {
        sha256: hash,
        name,
        mime: file.type || MIME[ext] || 'application/octet-stream',
        durationSec: buffer.duration,
        sampleRate: buffer.sampleRate,
        bytes: file.size,
      };
      engine.load(buffer);
      engine.setRate(get().rate);
      localStorage.setItem(LAST_KEY, JSON.stringify(asset));
      const w = get().viewWidth;
      set({
        song: { asset, peaks, peaksFrom },
        loading: null,
        selection: null,
        loopOn: false,
        playing: false,
        following: true,
        view: fitView(w, buffer.duration),
      });
    } catch (e) {
      set({ loading: null, error: e instanceof Error ? e.message : String(e) });
    }
  }

  const duration = () => get().song?.asset.durationSec ?? 0;

  return {
    song: null,
    loading: null,
    error: null,
    playing: false,
    selection: null,
    loopOn: false,
    rate: 1,
    view: { start: 0, pxPerSec: 10 },
    viewWidth: 800,
    following: true,

    importFile: (file) => open(file, { save: true }),

    async restoreLast() {
      const raw = localStorage.getItem(LAST_KEY);
      if (!raw || get().song || get().loading) return;
      try {
        const asset = JSON.parse(raw) as AssetRef;
        const f = await readFile(audioPath(asset));
        if (!f) return localStorage.removeItem(LAST_KEY);
        await open(new File([f], asset.name, { type: asset.mime }), { save: false });
      } catch {
        localStorage.removeItem(LAST_KEY);
      }
    },

    closeSong() {
      engine.unload();
      localStorage.removeItem(LAST_KEY);
      set({ song: null, selection: null, loopOn: false, playing: false });
    },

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
      const { view, song } = get();
      const d = duration();
      const wasFit = song && Math.abs(view.pxPerSec - get().viewWidth / d) < 1e-6;
      set({ viewWidth: w, view: wasFit ? fitView(w, d) : clampView(view, w, d) });
    },

    setView(v, manual = false) {
      set({ view: clampView(v, get().viewWidth, duration()), ...(manual && engine.playing ? { following: false } : {}) });
    },

    zoom(factor, focalX) {
      const { view, viewWidth } = get();
      // Zoom around the playhead when it's on screen, otherwise the centre.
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
  };
});
