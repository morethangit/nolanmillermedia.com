import { describe, expect, it } from 'vitest';
import { barBeat, beatsPerBar, downbeatsFrom, fitTaps, parseAllin1, retempo, snapTime, suggestionSections, uniformGrid } from './grid';

const beats = Array.from({ length: 33 }, (_, i) => 1 + i * 0.5); // 120 BPM from 1.0 s

describe('grid', () => {
  it('beats per bar', () => {
    expect(beatsPerBar([4, 4])).toBe(4);
    expect(beatsPerBar([3, 4])).toBe(3);
    expect(beatsPerBar([6, 8])).toBe(2);
    expect(beatsPerBar([12, 8])).toBe(4);
  });
  it('downbeats and bar:beat, with a pickup', () => {
    expect(downbeatsFrom(beats, 2.0, 4).slice(0, 3)).toEqual([2, 4, 6]);
    expect(barBeat(beats, 2.0, 4, 2.0)).toEqual({ bar: 1, beat: 1 });
    expect(barBeat(beats, 2.0, 4, 2.6)).toEqual({ bar: 1, beat: 2 });
    expect(barBeat(beats, 2.0, 4, 4.1)).toEqual({ bar: 2, beat: 1 });
    expect(barBeat(beats, 2.0, 4, 1.5)).toEqual({ bar: 0, beat: 4 }); // pickup
    expect(barBeat(beats, 2.0, 4, 0.5)).toBeNull(); // before the first beat
  });
  it('snaps to beat, bar and section edges', () => {
    const down = downbeatsFrom(beats, 1, 4);
    expect(snapTime(2.2, 'beat', { beats })).toBe(2);
    expect(snapTime(2.2, 'bar', { downbeats: down })).toBe(3);
    expect(snapTime(10.4, 'section', { sections: [{ start: 0, end: 10 } as never, { start: 10, end: 20 } as never] })).toBe(10);
    expect(snapTime(2.2, 'off', { beats })).toBe(2.2);
  });
  it('halves and doubles around beat one', () => {
    expect(retempo([0, 1, 2, 3, 4], 'half', 1).slice(0, 2)).toEqual([1, 3]);
    expect(retempo([0, 1, 2], 'double', 0)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(retempo([0, 3], 'triple', 0)).toEqual([0, 1, 2, 3]);
  });
  it('builds a uniform grid and fits taps (even with a missed tap)', () => {
    const g = uniformGrid(120, 1.25, 4);
    expect(g).toEqual([0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75]);
    const taps = [2.01, 2.5, 3.0, 4.02, 4.49, 5.0, 5.51];
    const r = fitTaps(taps)!;
    expect(r.bpm).toBeCloseTo(120, 0);
    expect(r.first).toBeCloseTo(2.0, 1);
    expect(fitTaps([1, 2])).toBeNull();
  });
  it('turns suggestions into tiled sections', () => {
    const s = suggestionSections([{ start: 0.4, end: 10, group: 'A' }, { start: 10, end: 20, group: 'B' }], 25);
    expect(s.map((x) => [x.start, x.end, x.accepted, x.group])).toEqual([[0, 10, false, 'A'], [10, 25, false, 'B']]);
  });
  it('reads allin1 output', () => {
    const r = parseAllin1([{ bpm: 72, beats: [0.5, 1.33], downbeats: [0.5], segments: [
      { start: 0, end: 0.5, label: 'start' }, { start: 0.5, end: 20, label: 'intro' }, { start: 20, end: 60, label: 'chorus' }, { start: 60, end: 61, label: 'end' },
    ] }]);
    expect(r.bpm).toBe(72);
    expect(r.segments.map((s) => s.label)).toEqual(['intro', 'chorus']);
    expect(() => parseAllin1({ foo: 1 })).toThrow(/allin1/);
  });
});
