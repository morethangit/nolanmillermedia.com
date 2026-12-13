export const INTERVAL = 0.6; // calibration clicks at 100 BPM

/** Median of tap-minus-click offsets, ignoring taps more than half a beat off. Exported for tests. */
export function latencyFromTaps(taps: number[], clicks: number[]): number | null {
  const offs: number[] = [];
  for (const t of taps) {
    let best = Infinity;
    for (const c of clicks) if (Math.abs(t - c) < Math.abs(best)) best = t - c;
    if (Math.abs(best) < INTERVAL / 2) offs.push(best);
  }
  if (offs.length < 6) return null;
  offs.sort((a, b) => a - b);
  return offs[Math.floor(offs.length / 2)]! * 1000;
}

