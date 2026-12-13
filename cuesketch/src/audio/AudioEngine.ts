// The single source of truth for song time. UI reads `engine.time` every frame;
// nothing else keeps its own clock.
import { clamp, positionAt, type LoopRange } from './clock';

export type EngineEvent = 'play' | 'pause' | 'ended' | 'seek' | 'load';

export interface AudioEngine {
  readonly duration: number;
  readonly playing: boolean;
  /** current song position in seconds */
  readonly time: number;
  readonly rate: number;
  readonly loop: LoopRange | null;
  decode(data: ArrayBuffer): Promise<AudioBuffer>;
  /** The shared context (created on first use), for calibration clicks and the like. */
  context(): AudioContext;
  load(buffer: AudioBuffer): void;
  unload(): void;
  /** Must be called from a user gesture the first time (iOS). */
  play(): Promise<void>;
  pause(): void;
  seek(t: number): void;
  setLoop(loop: LoopRange | null): void;
  setRate(rate: number): void;
  on(listener: (e: EngineEvent) => void): () => void;
}

type IOSNavigator = Navigator & { audioSession?: { type: string } };

/**
 * Desktop backend: one decoded AudioBuffer per track, played through AudioBufferSourceNodes
 * started at the same context time (sample-accurate once stems arrive in Phase 5).
 * Note: playbackRate on a buffer source changes pitch along with speed.
 */
export class BufferEngine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private anchorCtx = 0; // ctx.currentTime when the current source started
  private anchorPos = 0; // song position at that moment
  private paused = 0; // position while stopped
  private _playing = false;
  private _rate = 1;
  private _loop: LoopRange | null = null;
  private listeners = new Set<(e: EngineEvent) => void>();

  get duration() {
    return this.buffer?.duration ?? 0;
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
    const t = positionAt(this.anchorPos, this.ctx.currentTime - this.anchorCtx, this._rate, this.activeLoop());
    return Math.min(t, this.duration);
  }

  context(): AudioContext {
    if (!this.ctx) {
      // Play through the ring/silent switch on iOS where the API exists.
      const nav = navigator as IOSNavigator;
      if (nav.audioSession) nav.audioSession.type = 'playback';
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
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
    this.stopSource();
    this._playing = false;
    this.buffer = buffer;
    this.paused = 0;
    this._loop = null;
    this.emit('load');
  }

  unload() {
    this.stopSource();
    this._playing = false;
    this.buffer = null;
    this.paused = 0;
    this._loop = null;
    this.emit('load');
  }

  async play() {
    if (!this.buffer || this._playing) return;
    const ctx = this.context();
    if (ctx.state !== 'running') await ctx.resume();
    let from = this.paused;
    if (from >= this.duration - 0.01) from = this._loop?.start ?? 0; // play at the end restarts
    this.startSource(from);
    this._playing = true;
    this.emit('play');
  }

  pause() {
    if (!this._playing) return;
    this.paused = this.time;
    this.stopSource();
    this._playing = false;
    this.emit('pause');
  }

  seek(t: number) {
    const to = clamp(t, 0, this.duration);
    if (this._playing) this.startSource(to);
    else this.paused = to;
    this.emit('seek');
  }

  setLoop(loop: LoopRange | null) {
    const valid = loop && loop.end - loop.start >= 0.05 ? { start: Math.max(0, loop.start), end: Math.min(this.duration, loop.end) } : null;
    const now = this.time;
    this._loop = valid;
    if (this._playing) {
      // Restart so the native loop points apply; jump into the loop if we're outside it.
      const inside = valid && now >= valid.start && now < valid.end;
      this.startSource(valid && !inside ? valid.start : now);
    } else if (valid && (this.paused < valid.start || this.paused >= valid.end)) {
      this.paused = valid.start;
    }
    this.emit('seek');
  }

  setRate(rate: number) {
    const r = clamp(rate, 0.25, 2);
    if (this._playing && this.ctx && this.source) {
      const now = this.time;
      this.anchorCtx = this.ctx.currentTime;
      this.anchorPos = now;
      this.source.playbackRate.setValueAtTime(r, this.ctx.currentTime);
    }
    this._rate = r;
  }

  on(listener: (e: EngineEvent) => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private activeLoop(): LoopRange | null {
    return this._loop;
  }

  private startSource(from: number) {
    const ctx = this.ctx!;
    this.stopSource();
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this._rate;
    if (this._loop) {
      src.loop = true;
      src.loopStart = this._loop.start;
      src.loopEnd = this._loop.end;
    }
    src.connect(this.gain!);
    src.onended = () => {
      if (this.source !== src) return; // a replaced source, not the end of the song
      this.source = null;
      this._playing = false;
      this.paused = this.duration;
      this.emit('ended');
    };
    const when = ctx.currentTime;
    src.start(when, from);
    this.source = src;
    this.anchorCtx = when;
    this.anchorPos = from;
  }

  private stopSource() {
    const s = this.source;
    this.source = null;
    if (s) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
      s.disconnect();
    }
  }

  private emit(e: EngineEvent) {
    this.listeners.forEach((l) => l(e));
  }
}

export const engine: AudioEngine = new BufferEngine();
// Read-only handle for the Playwright tests and for debugging on a phone via Web Inspector.
(globalThis as { __engine?: AudioEngine }).__engine = engine;
