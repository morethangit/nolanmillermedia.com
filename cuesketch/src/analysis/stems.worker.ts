/// <reference lib="webworker" />
// Per-stem analysis: a loudness curve and onsets (spectral flux peaks), for stem lanes and suggested hits.
import { energyCurve } from './analyze';
import { features, normalizeOnset } from './dsp';

export type StemRequest = { x: Float32Array; sr: number };
export type StemResult = { energy: { hopSec: number; values: number[] }; onsets: number[]; strengths: number[] };

export function stemAnalysis(x: Float32Array, sr: number): StemResult {
  const energy = energyCurve(x, sr);
  const f = features(x, sr);
  const env = normalizeOnset(f.onset, Math.round(f.fps * 0.5));
  const onsets: number[] = [];
  const strengths: number[] = [];
  const w = Math.max(2, Math.round(f.fps * 0.05)); // a peak must be the highest within ±50 ms
  for (let i = 1; i < env.length - 1; i++) {
    const v = env[i]!;
    if (v < 1) continue; // below one standard deviation: noise
    let peak = true;
    for (let j = Math.max(0, i - w); j <= Math.min(env.length - 1, i + w); j++) if (env[j]! > v) { peak = false; break; }
    if (!peak) continue;
    onsets.push(Math.round(i * f.hopSec * 1000) / 1000);
    strengths.push(Math.round(v * 100) / 100);
  }
  return { energy, onsets, strengths };
}

if (typeof self !== 'undefined' && 'postMessage' in self && typeof window === 'undefined')
  self.onmessage = (e: MessageEvent<StemRequest>) => {
    try {
      self.postMessage({ ok: true, result: stemAnalysis(e.data.x, e.data.sr) });
    } catch (err) {
      self.postMessage({ ok: false, error: String(err) });
    }
  };
