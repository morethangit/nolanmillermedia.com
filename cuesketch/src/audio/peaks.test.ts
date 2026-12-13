import { describe, expect, it } from 'vitest';
import { computePeaks, decodePeaks, encodePeaks, peakRange } from './peaks';

describe('peaks', () => {
  const l = new Float32Array([0, 0.5, -0.5, 1, 0, 0, 0, 0.2]);
  const r = new Float32Array([0, 0.5, -0.5, 0, 0, 0, 0, 0.2]);
  const p = computePeaks([l, r], 4, 2); // 2 peaks per second

  it('averages channels and keeps min/max per block', () => {
    expect(Array.from(p.data)).toEqual([0, 0.5, -0.5, 0.5, 0, 0, 0, 0.2].map((x) => Math.fround(x)));
  });
  it('queries a time range', () => {
    expect(peakRange(p, 0, 1)).toEqual([-0.5, 0.5]);
    expect(peakRange(p, 1.5, 2).map((x) => +x.toFixed(3))).toEqual([0, 0.2]);
    expect(peakRange(p, 5, 6)).toEqual([0, 0]);
  });
  it('round-trips the cache format', () => {
    const back = decodePeaks(encodePeaks(p))!;
    expect(back.sampleRate).toBe(4);
    expect(back.samplesPerPeak).toBe(2);
    expect(Array.from(back.data)).toEqual(Array.from(p.data));
    expect(decodePeaks(new ArrayBuffer(8))).toBeNull();
  });
});
