// The single source of truth for song time. UI reads `engine.time` every frame;
// nothing else keeps its own clock.
//
// Two backends behind one interface (PLAN.md "Tech stack"):
// - BufferBackend: every track decoded to an AudioBuffer and started at the same context time, so stems are
//   sample-aligned. Precise, but a decoded 4-minute stereo stem is ~85 MB.
// - MediaBackend: one <audio> element per track through a MediaElementAudioSourceNode, re-synced when one drifts
//   more than 30 ms from the first. Streams compressed audio, so it fits in an iPhone's memory.
import { clamp, positionAt, type LoopRange } from './clock';

export type EngineEvent = 'play' | 'pause' | 'ended' | 'seek' | 'load';
export type BackendKind = 'buffer' | 'media';

/** A track to play: decoded (buffer backend) or a file to stream (media backend). */
export type TrackSource = { id: string; buffer?: AudioBuffer; file?: Blob; duration: number };

export interface AudioEngine {
  readonly duration: number;
  readonly playing: boolean;
  /** current song position in seconds */
  readonly time: number;
  readonly rate: number;
  readonly loop: LoopRange | null;
  readonly kind: BackendKind;
  decode(data: ArrayBuffer): Promise<AudioBuffer>;
  /** The shared context (created on first use), for calibration clicks and the like. */
  context(): AudioContext;
  /** One track, the mix (buffer backend). */
  load(buffer: AudioBuffer): void;
  /** Several tracks that play together. With the media backend each needs `file`; with the buffer backend, `buffer`. */
  loadTracks(tracks: TrackSource[], kind: BackendKind): void;
  unload(): void;
  /** Linear gain per track id (0 = silent). Unlisted tracks keep theirs. */
  setGains(gains: Record<string, number>): void;
  /** Track ids loaded now, with the gain each was last given (1 if never set). */
  gains(): Record<string, number>;
  /** Must be called from a user gesture the first time (iOS). */
  play(): Promise<void>;
  pause(): void;
  seek(t: number): void;
  setLoop(loop: LoopRange | null): void;
  setRate(rate: number): void;
  /** Largest gap between tracks right now, in seconds (0 for the buffer backend). */
  drift(): number;
  on(listener: (e: EngineEvent) => void): () => void;
}

type IOSNavigator = Navigator & { audioSession?: { type: string } };

/** What a backend does; the Engine below adds the shared state (context, listeners, rate, loop). */
interface Backend {
  readonly duration: number;
  load(tracks: TrackSource[]): void;
  unload(): void;
  setGain(id: string, g: number): void;
  /** Start from `from`; returns when audio is actually running. */
  start(from: number): Promise<void>;
  /** Stop; returns the position it stopped at. */
  stop(): number;
  position(): number;
  setRate(r: number): void;
  setLoop(loop: LoopRange | null): void;
  drift(): number;
  onEnded: () => void;
}

class BufferBackend implements Backend {
  private tracks: { id: string; buffer: AudioBuffer; gain: GainNode }[] = [];
  private sources: AudioBufferSourceNode[] = [];
  private anchorCtx = 0;
  private anchorPos = 0;
  private rate = 1;
  private loop: LoopRange | null = null;
  onEnded = () => {};
  constructor(private ctx: () => AudioContext, private out: () => AudioNode) {}

  get duration() {
    return Math.max(0, ...this.tracks.map((t) => t.buffer.duration));
  }
  load(tracks: TrackSource[]) {
    this.unload();
    const ctx = this.ctx();
    this.tracks = tracks.flatMap((t) => {
      if (!t.buffer) return [];
      const gain = ctx.createGain();
      gain.connect(this.out());
      return [{ id: t.id, buffer: t.buffer, gain }];
    });
  }
  unload() {
    this.stop();
    this.tracks.forEach((t) => t.gain.disconnect());
    this.tracks = [];
  }
  setGain(id: string, g: number) {
    const t = this.tracks.find((x) => x.id === id);
    if (t) t.gain.gain.setTargetAtTime(g, this.ctx().currentTime, 0.01);
  }
  async start(from: number) {
    const ctx = this.ctx();
    this.stop();
    // A few ms ahead so every source starts on the same sample.
    const when = ctx.currentTime + 0.01;
    const longest = this.tracks.reduce<(typeof this.tracks)[number] | null>((a, b) => (!a || b.buffer.duration > a.buffer.duration ? b : a), null);
    this.sources = this.tracks.map((t) => {
      const src = ctx.createBufferSource();
      src.buffer = t.buffer;
      src.playbackRate.value = this.rate;
      if (this.loop) {
        src.loop = true;
        src.loopStart = this.loop.start;
        src.loopEnd = this.loop.end;
      }
      src.connect(t.gain);
      if (t === longest)
        src.onended = () => {
          if (!this.sources.includes(src)) return; // replaced, not the end of the song
          this.sources = [];
          this.onEnded();
        };
      src.start(when, Math.min(from, Math.max(0, t.buffer.duration - 0.001)));
      return src;
    });
    this.anchorCtx = when;
    this.anchorPos = from;
  }
  stop(): number {
    const pos = this.position();
    const s = this.sources;
    this.sources = [];
    for (const src of s) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      src.disconnect();
    }
    return pos;
  }
  position() {
    const t = positionAt(this.anchorPos, this.ctx().currentTime - this.anchorCtx, this.rate, this.loop);
    return Math.min(t, this.duration);
  }
  setRate(r: number) {
    if (this.sources.length) {
      const now = this.position();
      this.anchorCtx = this.ctx().currentTime;
      this.anchorPos = now;
      for (const s of this.sources) s.playbackRate.setValueAtTime(r, this.ctx().currentTime);
    }
    this.rate = r;
  }
  setLoop(loop: LoopRange | null) {
    this.loop = loop;
  }
  drift() {
    return 0;
  }
}

class MediaBackend implements Backend {
  private tracks: { id: string; el: HTMLAudioElement; url: string; node: MediaElementAudioSourceNode; gain: GainNode; dur: number }[] = [];
  private rate = 1;
  private loop: LoopRange | null = null;
  private timer = 0;
  private running = false;
  // currentTime on some browsers only moves every ~20–250 ms; interpolate from the last change.
  private lastPos = 0;
  private lastAt = 0;
  onEnded = () => {};
  constructor(private ctx: () => AudioContext, private out: () => AudioNode) {}

  get duration() {
    return Math.max(0, ...this.tracks.map((t) => t.dur));
  }
  private get master() {
    return this.tracks.reduce<(typeof this.tracks)[number] | null>((a, b) => (!a || b.dur > a.dur ? b : a), null);
  }
  load(tracks: TrackSource[]) {
    this.unload();
    const ctx = this.ctx();
    this.tracks = tracks.flatMap((t) => {
      if (!t.file) return [];
      const url = URL.createObjectURL(t.file);
      const el = new Audio();
      el.preload = 'auto';
      el.src = url;
      (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      const node = ctx.createMediaElementSource(el);
      const gain = ctx.createGain();
      node.connect(gain).connect(this.out());
      return [{ id: t.id, el, url, node, gain, dur: t.duration }];
    });
    const m = this.master;
    if (m)
      m.el.onended = () => {
        if (!this.running) return;
        this.running = false;
        this.tracks.forEach((t) => t.el.pause());
        this.stopTimer();
        this.onEnded();
      };
  }
  unload() {
    this.stop();
    for (const t of this.tracks) {
      t.el.pause();
      t.el.removeAttribute('src');
      t.el.load();
      t.node.disconnect();
      t.gain.disconnect();
      URL.revokeObjectURL(t.url);
    }
    this.tracks = [];
  }
  setGain(id: string, g: number) {
    const t = this.tracks.find((x) => x.id === id);
    // Element volume is read-only on iOS, so gain goes through the graph.
    if (t) t.gain.gain.setTargetAtTime(g, this.ctx().currentTime, 0.01);
  }
  async start(from: number) {
    this.stopTimer();
    for (const t of this.tracks) {
      t.el.playbackRate = this.rate;
      t.el.currentTime = Math.min(from, Math.max(0, t.dur - 0.001));
    }
    await Promise.all(this.tracks.map((t) => t.el.play().catch(() => {})));
    this.running = true;
    this.lastPos = this.master?.el.currentTime ?? from;
    this.lastAt = performance.now();
    this.timer = window.setInterval(() => this.watch(), 100);
  }
  stop(): number {
    const pos = this.position();
    this.running = false;
    this.stopTimer();
    for (const t of this.tracks) t.el.pause();
    this.lastPos = pos;
    return pos;
  }
  position() {
    const m = this.master;
    if (!m) return 0;
    const ct = m.el.currentTime;
    if (!this.running) return ct;
    const now = performance.now();
    if (ct !== this.lastPos) {
      this.lastPos = ct;
      this.lastAt = now;
      return ct;
    }
    // Interpolate, but never more than 300 ms past the last reported time.
    return Math.min(this.duration, ct + Math.min(0.3, ((now - this.lastAt) / 1000) * this.rate));
  }
  setRate(r: number) {
    this.rate = r;
    for (const t of this.tracks) t.el.playbackRate = r;
  }
  setLoop(loop: LoopRange | null) {
    this.loop = loop;
  }
  drift() {
    const m = this.master;
    if (!m) return 0;
    return Math.max(0, ...this.tracks.filter((t) => t.el.currentTime < t.dur - 0.05).map((t) => Math.abs(t.el.currentTime - m.el.currentTime)));
  }
  private watch() {
    const m = this.master;
    if (!m || !this.running) return;
    const t = m.el.currentTime;
    if (this.loop && t >= this.loop.end) {
      void this.start(this.loop.start);
      return;
    }
    for (const x of this.tracks) {
      if (x === m || x.el.ended || t >= x.dur - 0.05) continue;
      if (Math.abs(x.el.currentTime - t) > 0.03) x.el.currentTime = t + 0.01;
    }
  }
  private stopTimer() {
    clearInterval(this.timer);
    this.timer = 0;
  }
}

export class Engine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buf = new BufferBackend(() => this.context(), () => this.master!);
  private med = new MediaBackend(() => this.context(), () => this.master!);
  private cur: Backend = this.buf;
  private _kind: BackendKind = 'buffer';
  private paused = 0;
  private _playing = false;
  private _rate = 1;
  private _loop: LoopRange | null = null;
  private listeners = new Set<(e: EngineEvent) => void>();

  constructor() {
    for (const b of [this.buf, this.med])
      b.onEnded = () => {
        this._playing = false;
        this.paused = this.duration;
        this.emit('ended');
      };
  }

  get kind() {
    return this._kind;
  }
  get duration() {
    return this.cur.duration;
  }
  get playing() {
    return this._playing;
  }
  get rate() {
    return this._rate;
  }
  get loop() {
    return this._loop;
  }
  get time(): number {
    if (!this._playing || !this.ctx) return this.paused;
    return this.cur.position();
  }

  context(): AudioContext {
    if (!this.ctx) {
      // Play through the ring/silent switch on iOS where the API exists.
      const nav = navigator as IOSNavigator;
      if (nav.audioSession) nav.audioSession.type = 'playback';
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      // iOS suspends or "interrupts" the context when the app is backgrounded or a call comes in.
      this.ctx.onstatechange = () => {
        if (this._playing && this.ctx?.state !== 'running') this.pause();
      };
    }
    return this.ctx;
  }

  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.context().decodeAudioData(data);
  }

  load(buffer: AudioBuffer) {
    this.loadTracks([{ id: 'mix', buffer, duration: buffer.duration }], 'buffer');
  }

  private _gains: Record<string, number> = {};

  loadTracks(tracks: TrackSource[], kind: BackendKind) {
    this._gains = Object.fromEntries(tracks.map((t) => [t.id, 1]));
    this.buf.unload();
    this.med.unload();
    this._playing = false;
    this._kind = kind;
    this.cur = kind === 'media' ? this.med : this.buf;
    this.context();
    this.cur.load(tracks);
    this.cur.setRate(this._rate);
    this.cur.setLoop(null);
    this.paused = 0;
    this._loop = null;
    this.emit('load');
  }

  unload() {
    this._gains = {};
    this.buf.unload();
    this.med.unload();
    this._playing = false;
    this.paused = 0;
    this._loop = null;
    this.emit('load');
  }

  setGains(gains: Record<string, number>) {
    for (const [id, g] of Object.entries(gains)) {
      if (!(id in this._gains)) continue;
      this._gains[id] = g;
      this.cur.setGain(id, g);
    }
  }

  gains() {
    return { ...this._gains };
  }

  async play() {
    if (!this.duration || this._playing) return;
    const ctx = this.context();
    if (ctx.state !== 'running') await ctx.resume();
    let from = this.paused;
    if (from >= this.duration - 0.01) from = this._loop?.start ?? 0; // play at the end restarts
    this._playing = true;
    await this.cur.start(from);
    this.emit('play');
  }

  pause() {
    if (!this._playing) return;
    this.paused = this.cur.stop();
    this._playing = false;
    this.emit('pause');
  }

  seek(t: number) {
    const to = clamp(t, 0, this.duration);
    if (this._playing) void this.cur.start(to);
    else this.paused = to;
    this.emit('seek');
  }

  setLoop(loop: LoopRange | null) {
    const valid = loop && loop.end - loop.start >= 0.05 ? { start: Math.max(0, loop.start), end: Math.min(this.duration, loop.end) } : null;
    const now = this.time;
    this._loop = valid;
    this.cur.setLoop(valid);
    if (this._playing) {
      // Restart so the loop points apply; jump into the loop if we're outside it.
      const inside = valid && now >= valid.start && now < valid.end;
      void this.cur.start(valid && !inside ? valid.start : now);
    } else if (valid && (this.paused < valid.start || this.paused >= valid.end)) {
      this.paused = valid.start;
    }
    this.emit('seek');
  }

  setRate(rate: number) {
    const r = clamp(rate, 0.25, 2);
    this.cur.setRate(r);
    this._rate = r;
  }

  drift() {
    return this._playing ? this.cur.drift() : 0;
  }

  on(listener: (e: EngineEvent) => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private emit(e: EngineEvent) {
    this.listeners.forEach((l) => l(e));
  }
}

export const engine: AudioEngine = new Engine();
// Read-only handle for the Playwright tests and for debugging on a phone via Web Inspector.
(globalThis as { __engine?: AudioEngine }).__engine = engine;
