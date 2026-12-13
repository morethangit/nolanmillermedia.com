// The full analysis pipeline. Runs in a worker; pure, so it is also tested directly in Vitest.
import { averagePeriod, detectKey, estimateTempo, features, normalizeOnset, trackBeats, type Features } from './dsp';

export const ENGINE = 'cuesketch-1';
export const ENERGY_HOP = 0.1;
const ONSET_LAG_FRAMES = 1;

export type SuggestedSection = { start: number; end: number; group: string };

export type AnalysisResult = {
  engine: string;
  bpm: number;
  bpmConfidence: number;
  key?: string;
  beats: number[];
  /** index into beats of the suggested beat 1 */
  downbeatIndex: number;
  energy: { hopSec: number; values: number[] };
  sections: SuggestedSection[];
  ms: number;
};

export type Progress = (stage: string, fraction: number) => void;

export function analyze(
  x: Float32Array,
  sr: number,
  opts: { beatsPerBar?: number; progress?: Progress; cancelled?: () => boolean } = {},
): AnalysisResult {
  const t0 = performance.now();
  const bpb = opts.beatsPerBar ?? 4;
  const progress = opts.progress ?? (() => {});
  const duration = x.length / sr;

  const f = features(x, sr, (p) => progress('Listening', p * 0.7), opts.cancelled);
  progress('Finding the beat', 0.72);
  const env = normalizeOnset(f.onset, Math.round(f.fps * 0.5));
  const tempo = estimateTempo(env, f.fps);
  let beatFrames = trackBeats(env, f.fps, tempo.bpm);
  if (beatFrames.length < 8) beatFrames = [];
  // Spectral flux peaks about one hop before the audible attack; shift to match what you hear.
  const beats = beatFrames.map((b) => (b + ONSET_LAG_FRAMES) / f.fps);
  const period = averagePeriod(beats);
  const bpm = period > 0 ? 60 / period : tempo.bpm;

  progress('Finding bars', 0.8);
  const downbeatIndex = beatFrames.length ? pickDownbeat(beatFrames, f, bpb) : 0;

  progress('Finding the key', 0.84);
  const key = keyOf(f);

  progress('Measuring energy', 0.87);
  const energy = energyCurve(x, sr);

  progress('Finding sections', 0.9);
  const bars: number[] = [];
  if (beats.length) for (let i = downbeatIndex % bpb; i < beats.length; i += bpb) bars.push(beats[i]!);
  const sections = suggestSections(f, bars, duration);

  progress('Done', 1);
  return {
    engine: ENGINE,
    bpm: Math.round(bpm * 10) / 10,
    bpmConfidence: beats.length ? Math.round(tempo.confidence * 100) / 100 : 0,
    key: key || undefined,
    beats: beats.map((b) => Math.round(b * 1000) / 1000),
    downbeatIndex,
    energy,
    sections,
    ms: Math.round(performance.now() - t0),
  };
}

/**
 * Which beat phase (0..bpb-1) starts bars: the one with the most low-frequency attack (kick, bass)
 * plus harmonic change (chords tend to change on beat 1).
 */
export function pickDownbeat(beatFrames: number[], f: Features, bpb: number): number {
  const chromaChange = (j: number) => {
    const w = 4;
    if (j - w < 0 || j + w >= f.n) return 0;
    let d = 0;
    for (let p = 0; p < 12; p++) {
      let before = 0;
      let after = 0;
      for (let k = 1; k <= w; k++) {
        before += f.chroma[(j - k) * 12 + p]!;
        after += f.chroma[(j + k) * 12 + p]!;
      }
      d += Math.abs(after - before) / w;
    }
    return d;
  };
  const low = (j: number) => Math.max(f.lowOnset[j - 1] ?? 0, f.lowOnset[j] ?? 0, f.lowOnset[j + 1] ?? 0, f.lowOnset[j + 2] ?? 0);
  // Normalise each cue across beats so neither dominates by scale.
  const lows = beatFrames.map((b) => low(Math.round(b)));
  const chg = beatFrames.map((b) => chromaChange(Math.round(b)));
  const nl = Math.max(...lows) || 1;
  const nc = Math.max(...chg) || 1;
  let best = 0;
  let bestScore = -Infinity;
  for (let k = 0; k < bpb; k++) {
    let s = 0;
    let c = 0;
    for (let i = k; i < beatFrames.length; i += bpb) {
      s += lows[i]! / nl + 0.5 * (chg[i]! / nc);
      c++;
    }
    const score = c ? s / c : 0;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}

function keyOf(f: Features): string {
  const avg = new Array<number>(12).fill(0);
  let any = false;
  for (let i = 0; i < f.n; i++) {
    const w = f.rms[i]!;
    for (let p = 0; p < 12; p++) avg[p]! += f.chroma[i * 12 + p]! * w;
    if (w > 0) any = true;
  }
  return any ? detectKey(avg).key : '';
}

/** RMS every 100 ms, on a 40 dB scale below the loudest moment: 0 = quiet, 1 = loudest. */
export function energyCurve(x: Float32Array, sr: number): { hopSec: number; values: number[] } {
  const hop = Math.round(sr * ENERGY_HOP);
  const n = Math.ceil(x.length / hop);
  const db: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0;
    const a = i * hop;
    const b = Math.min(x.length, a + hop);
    for (let j = a; j < b; j++) s += x[j]! * x[j]!;
    db.push(10 * Math.log10(1e-10 + s / Math.max(1, b - a)));
  }
  const max = Math.max(...db);
  return { hopSec: ENERGY_HOP, values: db.map((v) => Math.round(Math.max(0, Math.min(1, (v - (max - 40)) / 40)) * 1000) / 1000) };
}

const GROUP_LETTERS = 'ABCDEFGHIJKLMNOP';

/**
 * Section boundaries from novelty in a bar-by-bar self-similarity matrix (chroma for harmony,
 * MFCC for timbre), then grouping of similar sections so repeats share a letter.
 */
export function suggestSections(f: Features, barTimes: number[], duration: number): SuggestedSection[] {
  // Fall back to 2-second blocks if there is no beat grid.
  const edges = barTimes.length >= 8 ? barTimes : Array.from({ length: Math.floor(duration / 2) }, (_, i) => i * 2);
  const nb = edges.length;
  if (nb < 8) return [{ start: 0, end: duration, group: 'A' }];

  // MFCC z-scores per coefficient across the song.
  const C = 13;
  const mean = new Float64Array(C);
  const sd = new Float64Array(C);
  for (let i = 0; i < f.n; i++) for (let c = 1; c < C; c++) mean[c]! += f.mfcc[i * C + c]!;
  for (let c = 1; c < C; c++) mean[c]! /= f.n;
  for (let i = 0; i < f.n; i++) for (let c = 1; c < C; c++) sd[c]! += (f.mfcc[i * C + c]! - mean[c]!) ** 2;
  for (let c = 1; c < C; c++) sd[c] = Math.sqrt(sd[c]! / f.n) || 1;

  const vecs: Float64Array[] = [];
  for (let b = 0; b < nb; b++) {
    const a = Math.max(0, Math.round(edges[b]! * f.fps));
    const z = Math.min(f.n, Math.round((b + 1 < nb ? edges[b + 1]! : duration) * f.fps));
    const v = new Float64Array(12 + C - 1);
    for (let i = a; i < z; i++) {
      for (let p = 0; p < 12; p++) v[p]! += f.chroma[i * 12 + p]!;
      for (let c = 1; c < C; c++) v[11 + c]! += (f.mfcc[i * C + c]! - mean[c]!) / sd[c]!;
    }
    vecs.push(unit(v, 12)); // chroma and timbre halves each normalised, so both count equally
  }
  const S = (i: number, j: number) => dot(vecs[i]!, vecs[j]!) / 2;

  // Checkerboard-kernel novelty at two scales (4 and 8 bars).
  const nov = new Float64Array(nb);
  for (const L of [4, 8]) {
    const tmp = new Float64Array(nb);
    for (let i = 1; i < nb; i++) {
      let s = 0;
      for (let a = -L; a < L; a++)
        for (let b = -L; b < L; b++) {
          const x = i + a;
          const y = i + b;
          if (x < 0 || y < 0 || x >= nb || y >= nb) continue;
          const w = Math.exp(-((a + 0.5) ** 2 + (b + 0.5) ** 2) / (0.5 * L * L));
          s += (a < 0 === b < 0 ? 1 : -1) * w * S(x, y);
        }
      tmp[i] = Math.max(0, s);
    }
    const m = Math.max(...tmp) || 1;
    for (let i = 0; i < nb; i++) nov[i]! += tmp[i]! / m;
  }
  // Phrases usually start every 4 bars: a small bonus there.
  const first = 0;
  for (let i = 0; i < nb; i++) if ((i - first) % 4 === 0) nov[i]! *= 1.15;

  const m = nov.reduce((a, b) => a + b, 0) / nb;
  const sdv = Math.sqrt(nov.reduce((a, b) => a + (b - m) ** 2, 0) / nb);
  const peaks: number[] = [];
  for (let i = 2; i < nb - 2; i++) {
    let isMax = true;
    for (let k = -2; k <= 2; k++) if (nov[i + k]! > nov[i]!) isMax = false;
    if (isMax && nov[i]! > m + 0.3 * sdv) peaks.push(i);
  }
  peaks.sort((a, b) => nov[b]! - nov[a]!);
  const maxCount = Math.max(1, Math.floor(nb / 4));
  const chosen: number[] = [];
  for (const p of peaks) {
    if (chosen.length >= maxCount) break;
    if (chosen.every((q) => Math.abs(q - p) >= 4)) chosen.push(p);
  }
  chosen.sort((a, b) => a - b);

  const bounds = [0, ...chosen.map((i) => edges[i]!), duration];
  const barRanges = [0, ...chosen, nb];
  // Group: compare section means; join the most similar earlier group if close enough.
  const reps: { vec: Float64Array; letter: string }[] = [];
  const out: SuggestedSection[] = [];
  for (let s = 0; s + 1 < bounds.length; s++) {
    const v = new Float64Array(vecs[0]!.length);
    for (let b = barRanges[s]!; b < barRanges[s + 1]!; b++) for (let k = 0; k < v.length; k++) v[k]! += vecs[b]![k]!;
    const u = unit(v, 12);
    let best: (typeof reps)[number] | null = null;
    let bestSim = 0.82;
    for (const r of reps) {
      const sim = dot(u, r.vec) / 2;
      if (sim > bestSim) {
        bestSim = sim;
        best = r;
      }
    }
    const letter = best?.letter ?? GROUP_LETTERS[Math.min(reps.length, GROUP_LETTERS.length - 1)]!;
    if (!best) reps.push({ vec: u, letter });
    out.push({ start: s === 0 ? 0 : bounds[s]!, end: bounds[s + 1]!, group: letter });
  }
  return out;
}

function unit(v: Float64Array, split: number): Float64Array {
  for (const [a, b] of [[0, split], [split, v.length]] as const) {
    let n = 0;
    for (let i = a; i < b; i++) n += v[i]! * v[i]!;
    n = Math.sqrt(n) || 1;
    for (let i = a; i < b; i++) v[i]! /= n;
  }
  return v;
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}
