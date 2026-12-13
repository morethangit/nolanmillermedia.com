// Pure transport math, shared by the engine and the tests.

export type LoopRange = { start: number; end: number };

/**
 * Song position for a source started at `anchorPos` (seconds into the song) that has been
 * running for `elapsed` seconds of context time at `rate`. With a loop, the source wraps
 * from loop.end back to loop.start, as AudioBufferSourceNode does natively.
 */
export function positionAt(anchorPos: number, elapsed: number, rate: number, loop: LoopRange | null): number {
  const raw = anchorPos + Math.max(0, elapsed) * rate;
  if (!loop) return raw;
  const len = loop.end - loop.start;
  if (len <= 0 || raw < loop.end) return raw;
  return loop.start + ((raw - loop.end) % len);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** m:ss.t, or h:mm:ss.t past an hour. */
export function formatTime(sec: number, decimals = 1): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const f = 10 ** decimals;
  const t = Math.floor(sec * f + 1e-6) / f;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = s.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
