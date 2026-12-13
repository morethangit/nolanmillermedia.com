// Synthetic songs with known tempo, key and structure, for the analysis tests.

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
}

export type Part = { bars: number; chord: number[]; bright: boolean };

/**
 * Drums (kick on 1 and 3, snare on 2 and 4, eighth-note hats) plus a sustained chord.
 * `meter` 3 gives kick on 1 only; `compound` treats each beat as a dotted quarter with three eighths.
 */
export function song(opts: { bpm: number; parts: Part[]; sr?: number; meter?: number; compound?: boolean; lead?: number; seed?: number }) {
  const sr = opts.sr ?? 22050;
  const meter = opts.meter ?? 4;
  const beat = 60 / opts.bpm;
  const lead = opts.lead ?? 0.5;
  const totalBars = opts.parts.reduce((a, p) => a + p.bars, 0);
  const dur = lead + totalBars * meter * beat + 0.5;
  const x = new Float32Array(Math.ceil(dur * sr));
  const noise = rng(opts.seed ?? 7);
  const hit = (t: number, kind: 'kick' | 'snare' | 'hat', gain = 1) => {
    const a = Math.round(t * sr);
    const len = Math.round((kind === 'kick' ? 0.18 : kind === 'snare' ? 0.12 : 0.03) * sr);
    for (let i = 0; i < len && a + i < x.length; i++) {
      const tt = i / sr;
      const env = Math.exp(-tt * (kind === 'kick' ? 25 : kind === 'snare' ? 30 : 120));
      const v = kind === 'kick' ? Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-tt * 40)) * tt) : noise() * (kind === 'hat' ? 0.4 : 0.8);
      x[a + i]! += v * env * gain * 0.6;
    }
  };
  const beats: number[] = [];
  let bar = 0;
  for (const part of opts.parts) {
    for (let b = 0; b < part.bars; b++, bar++) {
      for (let k = 0; k < meter; k++) {
        const t = lead + (bar * meter + k) * beat;
        beats.push(t);
        if (k === 0) hit(t, 'kick', 1.6); // beat 1 accented, as most arrangements do
        else if (meter === 4 && k === 2) hit(t, 'kick', 0.9);
        if ((meter === 4 && (k === 1 || k === 3)) || (meter === 3 && k > 0)) hit(t, 'snare', 0.8);
        const subs = opts.compound ? 3 : 2;
        for (let s = 0; s < subs; s++) hit(t + (s * beat) / subs, 'hat', part.bright ? 0.9 : 0.4);
      }
      // Chord for the bar.
      const t0 = lead + bar * meter * beat;
      const t1 = t0 + meter * beat;
      for (let i = Math.round(t0 * sr); i < Math.min(x.length, Math.round(t1 * sr)); i++) {
        const t = i / sr;
        let v = 0;
        for (const midi of part.chord) {
          const f = 440 * 2 ** ((midi - 69) / 12);
          v += Math.sin(2 * Math.PI * f * t) + (part.bright ? 0.5 * Math.sin(4 * Math.PI * f * t) + 0.3 * Math.sin(6 * Math.PI * f * t) : 0);
        }
        x[i]! += v * 0.05;
      }
    }
  }
  return { x, sr, beats, dur };
}

export const C_MAJOR = [60, 64, 67];
export const A_MINOR = [57, 60, 64];
export const F_MAJOR = [53, 57, 60];
export const G_MAJOR = [55, 59, 62];
export const E_MINOR = [52, 55, 59];
