// Signal-processing building blocks for the analysis worker. Pure functions over typed arrays,
// no DOM, so they run in a worker and in Vitest alike.

export class FFT {
  readonly n: number;
  private rev: Uint32Array;
  private cos: Float64Array;
  private sin: Float64Array;
  constructor(n: number) {
    if (n & (n - 1)) throw new Error('FFT size must be a power of two');
    this.n = n;
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / n);
      this.sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
  }
  /** In-place forward transform. */
  transform(re: Float64Array, im: Float64Array) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i]!;
      if (j > i) {
        let t = re[i]!;
        re[i] = re[j]!;
        re[j] = t;
        t = im[i]!;
        im[i] = im[j]!;
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j;
          const b = a + half;
          const c = this.cos[k]!;
          const s = this.sin[k]!;
          const tr = re[b]! * c + im[b]! * s;
          const ti = im[b]! * c - re[b]! * s;
          re[b] = re[a]! - tr;
          im[b] = im[a]! - ti;
          re[a] = re[a]! + tr;
          im[a] = im[a]! + ti;
        }
      }
    }
  }
}

/** Average channels and decimate by an integer factor to roughly `target` Hz (box filter; fine below ~5 kHz). */
export function mixdown(channels: Float32Array[], sampleRate: number, target = 22050): { data: Float32Array; sampleRate: number } {
  const f = Math.max(1, Math.round(sampleRate / target));
  const len = channels[0]?.length ?? 0;
  const out = new Float32Array(Math.floor(len / f));
  const k = 1 / (f * Math.max(1, channels.length));
  for (let i = 0; i < out.length; i++) {
    let v = 0;
    const base = i * f;
    for (const ch of channels) for (let j = 0; j < f; j++) v += ch[base + j]!;
    out[i] = v * k;
  }
  return { data: out, sampleRate: sampleRate / f };
}

export type Features = {
  fps: number; // frames per second
  hopSec: number;
  n: number;
  onset: Float32Array; // full-band spectral flux
  lowOnset: Float32Array; // < 150 Hz flux (kick / bass), for downbeats
  chroma: Float32Array; // n × 12, each frame max-normalised
  mfcc: Float32Array; // n × 13
  rms: Float32Array; // per frame
};

export const FRAME = 2048;
export const HOP = 512;
const MELS = 24;
const CEPS = 13;

/** Short-time features with frames centred on i × HOP. Calls `progress(0..1)` now and then. */
export function features(x: Float32Array, sr: number, progress?: (f: number) => void, cancelled?: () => boolean): Features {
  const N = FRAME;
  const fft = new FFT(N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const bins = N / 2;
  const n = Math.floor(x.length / HOP) + 1;

  // Pitch-class map for 100 Hz – 2.5 kHz.
  const pc = new Int8Array(bins).fill(-1);
  for (let k = 1; k < bins; k++) {
    const f = (k * sr) / N;
    if (f < 100 || f > 2500) continue;
    pc[k] = (((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12) as number;
  }
  const lowMax = Math.ceil((150 * N) / sr);
  const fluxMax = Math.min(bins, Math.ceil((8000 * N) / sr));

  // Triangular mel filters, 40 Hz – min(8 kHz, Nyquist).
  const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
  const imel = (m: number) => 700 * (10 ** (m / 2595) - 1);
  const lo = mel(40);
  const hi = mel(Math.min(8000, sr / 2));
  const edges = Array.from({ length: MELS + 2 }, (_, i) => (imel(lo + ((hi - lo) * i) / (MELS + 1)) * N) / sr);
  const melW: { k: number; b: number; w: number }[] = [];
  for (let b = 0; b < MELS; b++) {
    const [l, c, r] = [edges[b]!, edges[b + 1]!, edges[b + 2]!];
    for (let k = Math.max(1, Math.floor(l)); k <= Math.min(bins - 1, Math.ceil(r)); k++) {
      const w = k < c ? (k - l) / (c - l) : (r - k) / (r - c);
      if (w > 0) melW.push({ k, b, w });
    }
  }
  const dct = new Float64Array(CEPS * MELS);
  for (let c = 0; c < CEPS; c++) for (let b = 0; b < MELS; b++) dct[c * MELS + b] = Math.cos((Math.PI * c * (b + 0.5)) / MELS);

  const onset = new Float32Array(n);
  const lowOnset = new Float32Array(n);
  const chroma = new Float32Array(n * 12);
  const mfcc = new Float32Array(n * CEPS);
  const rms = new Float32Array(n);
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  const mels = new Float64Array(MELS);

  for (let i = 0; i < n; i++) {
    if (i % 1000 === 0) {
      if (cancelled?.()) throw new Error('cancelled');
      progress?.(i / n);
    }
    const start = i * HOP - N / 2;
    let e = 0;
    for (let j = 0; j < N; j++) {
      const s = start + j;
      const v = s >= 0 && s < x.length ? x[s]! : 0;
      re[j] = v * win[j]!;
      im[j] = 0;
      if (j >= N / 2 - HOP / 2 && j < N / 2 + HOP / 2) e += v * v;
    }
    rms[i] = Math.sqrt(e / HOP);
    fft.transform(re, im);
    let flux = 0;
    let lflux = 0;
    const cbase = i * 12;
    for (let k = 1; k < bins; k++) {
      const mag = Math.hypot(re[k]!, im[k]!);
      const lm = Math.log1p(100 * mag);
      cur[k] = lm;
      const d = lm - prev[k]!;
      if (d > 0 && k < fluxMax) {
        flux += d;
        if (k <= lowMax) lflux += d;
      }
      const p = pc[k]!;
      if (p >= 0) chroma[cbase + p]! += mag;
    }
    onset[i] = flux;
    lowOnset[i] = lflux;
    let cmax = 0;
    for (let p = 0; p < 12; p++) cmax = Math.max(cmax, chroma[cbase + p]!);
    if (cmax > 0) for (let p = 0; p < 12; p++) chroma[cbase + p]! /= cmax;
    mels.fill(0);
    for (const { k, b, w } of melW) {
      const pw = re[k]! * re[k]! + im[k]! * im[k]!;
      mels[b]! += w * pw;
    }
    for (let b = 0; b < MELS; b++) mels[b] = Math.log10(1e-10 + mels[b]!);
    for (let c = 0; c < CEPS; c++) {
      let v = 0;
      for (let b = 0; b < MELS; b++) v += dct[c * MELS + b]! * mels[b]!;
      mfcc[i * CEPS + c] = v;
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  progress?.(1);
  const fps = sr / HOP;
  return { fps, hopSec: 1 / fps, n, onset, lowOnset, chroma, mfcc, rms };
}

/** Remove slow trends (moving average over `w` frames), half-wave rectify, scale to unit std. */
export function normalizeOnset(env: Float32Array, w: number): Float32Array {
  const n = env.length;
  const out = new Float32Array(n);
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i]! + env[i]!;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w);
    const b = Math.min(n, i + w + 1);
    const v = Math.max(0, env[i]! - (pre[b]! - pre[a]!) / (b - a));
    out[i] = v;
    sq += v * v;
  }
  const sd = Math.sqrt(sq / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) out[i]! /= sd;
  return out;
}

export type TempoEstimate = { bpm: number; confidence: number };

/** Global tempo from the onset envelope's autocorrelation, weighted toward ~120 BPM. */
export function estimateTempo(raw: Float32Array, fps: number, minBpm = 50, maxBpm = 220): TempoEstimate {
  // Smooth first (σ ≈ 1.5 frames) so periods that aren't a whole number of frames still correlate.
  const env = smooth(raw, 1.5);
  const n = env.length;
  const maxLag = Math.ceil((60 * fps) / minBpm) + 2;
  const minLag = Math.max(1, Math.floor((60 * fps) / maxBpm));
  const acf = new Float64Array(maxLag + 2);
  for (let lag = 0; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += env[i]! * env[i + lag]!;
    acf[lag] = s / Math.max(1, n - lag);
  }
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (!(acf[lag]! >= acf[lag - 1]! && acf[lag]! >= acf[lag + 1]!)) continue;
    const bpm = (60 * fps) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    // Reward lags whose double also correlates: real beats repeat at 2× the period.
    const two = 2 * lag <= maxLag + 1 ? acf[2 * lag]! : acf[lag]!;
    const score = (acf[lag]! + 0.5 * two) * prior;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0 || acf[0]! <= 0) return { bpm: 0, confidence: 0 };
  const a = acf[best - 1]!;
  const b = acf[best]!;
  const c = acf[best + 1]!;
  const den = a - 2 * b + c;
  const lag = best + (den !== 0 ? (0.5 * (a - c)) / den : 0);
  return { bpm: (60 * fps) / lag, confidence: Math.max(0, Math.min(1, b / acf[0]!)) };
}

/** Ellis (2007) dynamic-programming beat tracker. Returns beat positions in (fractional) frames. */
export function trackBeats(env: Float32Array, fps: number, bpm: number, tightness = 100): number[] {
  const n = env.length;
  if (!bpm || n < 4) return [];
  const p = (60 * fps) / bpm;
  // Local score: onset envelope smoothed with a narrow Gaussian (σ = p/32).
  const half = Math.round(p);
  const g = Array.from({ length: 2 * half + 1 }, (_, i) => Math.exp(-0.5 * (((i - half) * 32) / p) ** 2));
  const local = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = -half; j <= half; j++) {
      const k = i + j;
      if (k >= 0 && k < n) s += env[k]! * g[j + half]!;
    }
    local[i] = s;
  }
  let lmax = 0;
  for (let i = 0; i < n; i++) lmax = Math.max(lmax, local[i]!);
  const thresh = 0.01 * lmax;
  const cum = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.round(2 * p);
  const hi = Math.max(1, Math.round(p / 2));
  let first = true;
  for (let i = 0; i < n; i++) {
    let best = -Infinity;
    let arg = -1;
    for (let j = Math.max(0, i - lo); j <= i - hi; j++) {
      const s = cum[j]! - tightness * Math.log((i - j) / p) ** 2;
      if (s > best) {
        best = s;
        arg = j;
      }
    }
    cum[i] = local[i]! + (arg >= 0 ? best : 0);
    if (first && local[i]! < thresh) back[i] = -1;
    else {
      back[i] = arg;
      first = false;
    }
  }
  // Last beat: the latest local maximum of the cumulative score above half the median of maxima.
  const maxima: number[] = [];
  for (let i = 1; i < n - 1; i++) if (cum[i]! > cum[i - 1]! && cum[i]! >= cum[i + 1]!) maxima.push(i);
  if (!maxima.length) return [];
  const vals = maxima.map((i) => cum[i]!).sort((a, b) => a - b);
  const med = vals[Math.floor(vals.length / 2)]!;
  let last = maxima[maxima.length - 1]!;
  for (let k = maxima.length - 1; k >= 0; k--)
    if (cum[maxima[k]!]! * 2 > med) {
      last = maxima[k]!;
      break;
    }
  const beats: number[] = [];
  for (let i = last; i >= 0; i = back[i]!) beats.push(i);
  beats.reverse();
  // Trim weak beats at both ends (silence before/after the song).
  const strength = beats.map((b) => local[b]!);
  const rmsS = Math.sqrt(strength.reduce((a, v) => a + v * v, 0) / Math.max(1, strength.length));
  let a = 0;
  let z = beats.length;
  while (a < z && strength[a]! < 0.5 * rmsS) a++;
  while (z > a && strength[z - 1]! < 0.5 * rmsS) z--;
  // Sub-frame refinement: parabola through the local score.
  return beats.slice(a, z).map((b) => {
    if (b <= 0 || b >= n - 1) return b;
    const [l, c, r] = [local[b - 1]!, local[b]!, local[b + 1]!];
    const den = l - 2 * c + r;
    const off = den !== 0 ? (0.5 * (l - r)) / den : 0;
    return b + Math.max(-0.5, Math.min(0.5, off));
  });
}

/** Least-squares slope of times against index: the average beat period. */
export function averagePeriod(times: number[]): number {
  const n = times.length;
  if (n < 2) return 0;
  const mx = (n - 1) / 2;
  const my = times.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (times[i]! - my);
    den += (i - mx) ** 2;
  }
  return num / den;
}

// Krumhansl–Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return num / Math.sqrt(da * db || 1);
}

/** "G", "Em", … from an average chroma vector. */
export function detectKey(chroma: number[]): { key: string; strength: number } {
  let best = { key: '', strength: -Infinity };
  for (let root = 0; root < 12; root++) {
    const rot = (prof: number[]) => Array.from({ length: 12 }, (_, i) => prof[(i - root + 12) % 12]!);
    const maj = pearson(chroma, rot(MAJOR));
    const min = pearson(chroma, rot(MINOR));
    if (maj > best.strength) best = { key: NOTE_NAMES[root]!, strength: maj };
    if (min > best.strength) best = { key: `${NOTE_NAMES[root]}m`, strength: min };
  }
  return best;
}

export function smooth(x: Float32Array, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2));
  const ks = k.reduce((a, b) => a + b, 0);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) {
      const v = x[i + j];
      if (v !== undefined) s += v * k[j + r]!;
    }
    out[i] = s / ks;
  }
  return out;
}
