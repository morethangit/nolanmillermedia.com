import { describe, expect, it } from 'vitest';
import { clampView, fitView, follow, tickStep, xToTime, zoomAt } from './view';

describe('view', () => {
  const W = 1000;
  const D = 200;
  it('fits the whole song', () => {
    expect(fitView(W, D)).toEqual({ start: 0, pxPerSec: 5 });
  });
  it('cannot zoom out past fit or scroll past the ends', () => {
    expect(clampView({ start: -10, pxPerSec: 1 }, W, D)).toEqual({ start: 0, pxPerSec: 5 });
    expect(clampView({ start: 190, pxPerSec: 10 }, W, D)).toEqual({ start: 100, pxPerSec: 10 });
  });
  it('zooms around the focal point', () => {
    const v = { start: 0, pxPerSec: 10 };
    const z = zoomAt(v, 2, 500, W, D);
    expect(z.pxPerSec).toBe(20);
    expect(xToTime(z, 500)).toBeCloseTo(xToTime(v, 500));
  });
  it('pages to follow the playhead', () => {
    const v = { start: 0, pxPerSec: 10 }; // 0–100 s visible
    expect(follow(v, 50, W, D)).toBe(v);
    expect(follow(v, 90, W, D).start).toBeCloseTo(80);
    expect(follow(v, 199, W, D).start).toBe(100);
  });
  it('picks readable ticks', () => {
    expect(tickStep(5)).toBe(30);
    expect(tickStep(100)).toBe(1);
  });
});
