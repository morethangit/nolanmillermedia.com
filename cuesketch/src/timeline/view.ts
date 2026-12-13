// Timeline viewport math: which seconds are on screen, at what zoom. Pure for testing.
import { clamp } from '../audio/clock';

export type View = { start: number; pxPerSec: number };

export const MAX_PX_PER_SEC = 1500;

export function minPxPerSec(width: number, duration: number): number {
  return duration > 0 && width > 0 ? width / duration : 1;
}

export function clampView(v: View, width: number, duration: number): View {
  const pps = clamp(v.pxPerSec, minPxPerSec(width, duration), MAX_PX_PER_SEC);
  const visible = width / pps;
  const start = clamp(v.start, 0, Math.max(0, duration - visible));
  return { start, pxPerSec: pps };
}

export function fitView(width: number, duration: number): View {
  return { start: 0, pxPerSec: minPxPerSec(width, duration) };
}

/** Zoom by `factor` keeping the time under screen x `focalX` fixed. */
export function zoomAt(v: View, factor: number, focalX: number, width: number, duration: number): View {
  const t = v.start + focalX / v.pxPerSec;
  const pps = clamp(v.pxPerSec * factor, minPxPerSec(width, duration), MAX_PX_PER_SEC);
  return clampView({ start: t - focalX / pps, pxPerSec: pps }, width, duration);
}

export const timeToX = (v: View, t: number) => (t - v.start) * v.pxPerSec;
export const xToTime = (v: View, x: number) => v.start + x / v.pxPerSec;

/** Keep the playhead on screen while following: page forward once it passes 85% of the width. */
export function follow(v: View, t: number, width: number, duration: number): View {
  const x = timeToX(v, t);
  if (x >= 0 && x <= width * 0.85) return v;
  return clampView({ ...v, start: t - (width * 0.1) / v.pxPerSec }, width, duration);
}

/** A "nice" tick step in seconds for a ruler at this zoom, aiming for ~90px between labels. */
export function tickStep(pxPerSec: number): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  return steps.find((s) => s * pxPerSec >= 90) ?? 600;
}
