// Waveform peaks: min/max pairs of the channel-averaged signal, computed once per asset and cached.

export const SAMPLES_PER_PEAK = 256; // ~172 pairs per second at 44.1 kHz: enough for close zoom

export type Peaks = {
  sampleRate: number;
  samplesPerPeak: number;
  /** interleaved [min0, max0, min1, max1, …] in -1..1 */
  data: Float32Array;
};

export function computePeaks(channels: Float32Array[], sampleRate: number, samplesPerPeak = SAMPLES_PER_PEAK): Peaks {
  const len = channels[0]?.length ?? 0;
  const n = Math.ceil(len / samplesPerPeak);
  const data = new Float32Array(n * 2);
  const k = 1 / Math.max(1, channels.length);
  for (let p = 0; p < n; p++) {
    const from = p * samplesPerPeak;
    const to = Math.min(len, from + samplesPerPeak);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = from; i < to; i++) {
      let v = 0;
      for (const ch of channels) v += ch[i]!;
      v *= k;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    data[2 * p] = lo === Infinity ? 0 : lo;
    data[2 * p + 1] = hi === -Infinity ? 0 : hi;
  }
  return { sampleRate, samplesPerPeak, data };
}

/** Min/max of the peaks covering [t0, t1) seconds. Returns [0, 0] outside the audio. */
export function peakRange(peaks: Peaks, t0: number, t1: number): [number, number] {
  const per = peaks.sampleRate / peaks.samplesPerPeak; // peaks per second
  const n = peaks.data.length / 2;
  let a = Math.floor(t0 * per);
  let b = Math.max(a + 1, Math.ceil(t1 * per));
  if (b <= 0 || a >= n) return [0, 0];
  a = Math.max(0, a);
  b = Math.min(n, b);
  let lo = Infinity;
  let hi = -Infinity;
  for (let p = a; p < b; p++) {
    const mn = peaks.data[2 * p]!;
    const mx = peaks.data[2 * p + 1]!;
    if (mn < lo) lo = mn;
    if (mx > hi) hi = mx;
  }
  return [lo, hi];
}

// Binary cache format: 16-byte header ("CSPK", version, sampleRate, samplesPerPeak) + float32 data.
export function encodePeaks(p: Peaks): ArrayBuffer {
  const buf = new ArrayBuffer(16 + p.data.byteLength);
  const v = new DataView(buf);
  v.setUint32(0, 0x4353504b); // "CSPK"
  v.setUint32(4, 1);
  v.setUint32(8, p.sampleRate);
  v.setUint32(12, p.samplesPerPeak);
  new Float32Array(buf, 16).set(p.data);
  return buf;
}

export function decodePeaks(buf: ArrayBuffer): Peaks | null {
  if (buf.byteLength < 16 || (buf.byteLength - 16) % 4) return null;
  const v = new DataView(buf);
  if (v.getUint32(0) !== 0x4353504b || v.getUint32(4) !== 1) return null;
  return { sampleRate: v.getUint32(8), samplesPerPeak: v.getUint32(12), data: new Float32Array(buf.slice(16)) };
}
