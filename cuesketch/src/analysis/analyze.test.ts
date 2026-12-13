import { describe, expect, it } from 'vitest';
import { analyze } from './analyze';
import { A_MINOR, C_MAJOR, E_MINOR, G_MAJOR, song } from './synth';

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const halfDouble = (got: number, want: number) => [want, want / 2, want * 2].some((w) => near(got, w, 1));

describe('tempo and beats', () => {
  for (const bpm of [128, 96, 140, 120]) {
    it(`${bpm} BPM pop groove`, () => {
      const s = song({ bpm, parts: [{ bars: 16, chord: C_MAJOR, bright: true }] });
      const r = analyze(s.x, s.sr);
      expect(near(r.bpm, bpm, 1)).toBe(true);
      // Beats land on the drum hits (±30 ms).
      const hits = r.beats.filter((b) => s.beats.some((t) => Math.abs(t - b) < 0.03)).length;
      expect(hits / r.beats.length).toBeGreaterThan(0.9);
    });
  }

  it('72 BPM ballad: 72 or an offered half/double', () => {
    const s = song({ bpm: 72, parts: [{ bars: 12, chord: G_MAJOR, bright: false }] });
    const r = analyze(s.x, s.sr);
    expect(halfDouble(r.bpm, 72)).toBe(true);
  });

  it('6/8 at 60 dotted-quarter beats: one of 60/120/180 family', () => {
    const s = song({ bpm: 60, meter: 2, compound: true, parts: [{ bars: 16, chord: E_MINOR, bright: true }] });
    const r = analyze(s.x, s.sr, { beatsPerBar: 2 });
    expect([60, 120, 180, 30, 90].some((w) => near(r.bpm, w, 1))).toBe(true);
  });

  it('finds beat 1 from the kick pattern', () => {
    const s = song({ bpm: 110, meter: 4, parts: [{ bars: 16, chord: C_MAJOR, bright: true }], lead: 0.5 });
    const r = analyze(s.x, s.sr);
    const one = r.beats[r.downbeatIndex]!;
    // bar starts are at lead + k × 4 beats
    const bar = (4 * 60) / 110;
    const phase = (((one - 0.5) % bar) + bar) % bar;
    expect(Math.min(phase, bar - phase)).toBeLessThan(0.05);
  });
});

describe('key', () => {
  it('C major and A minor', () => {
    const c = song({ bpm: 120, parts: [{ bars: 8, chord: C_MAJOR, bright: false }, { bars: 4, chord: G_MAJOR, bright: false }] });
    expect(analyze(c.x, c.sr).key).toBe('C');
    const a = song({ bpm: 120, parts: [{ bars: 8, chord: A_MINOR, bright: false }, { bars: 4, chord: E_MINOR, bright: false }] });
    expect(analyze(a.x, a.sr).key).toBe('Am');
  });
});

describe('sections', () => {
  it('finds A B A B blocks and groups the repeats', () => {
    const A = { bars: 8, chord: C_MAJOR, bright: false };
    const B = { bars: 8, chord: A_MINOR, bright: true };
    const s = song({ bpm: 120, parts: [A, B, A, B], lead: 0.5 });
    const r = analyze(s.x, s.sr);
    const blockLen = 8 * 2; // 8 bars × 2 s
    const expected = [1, 2, 3].map((k) => 0.5 + k * blockLen);
    for (const e of expected) expect(r.sections.some((x) => Math.abs(x.start - e) < 2.1)).toBe(true);
    // Repeats share a group: sections starting in the 1st and 3rd blocks match, 2nd and 4th match.
    const groupAt = (t: number) => r.sections.find((x) => x.start <= t && t < x.end)!.group;
    expect(groupAt(8)).toBe(groupAt(40));
    expect(groupAt(24)).toBe(groupAt(56));
    expect(groupAt(8)).not.toBe(groupAt(24));
  });

  it('energy is 0..1 at 10 values per second', () => {
    const s = song({ bpm: 120, parts: [{ bars: 4, chord: C_MAJOR, bright: true }] });
    const r = analyze(s.x, s.sr);
    expect(r.energy.hopSec).toBe(0.1);
    expect(r.energy.values.length).toBeCloseTo(s.dur * 10, -1);
    expect(Math.max(...r.energy.values)).toBe(1);
  });
});
