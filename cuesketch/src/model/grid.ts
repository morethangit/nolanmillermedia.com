// Beat grid: bars, snapping, tempo changes and tap tempo. Pure functions over the analysis data.
import type { Analysis, Project, Section, SectionLabel } from './types';
import { LABEL_COLORS, uid } from './project';

export type SnapMode = 'off' | 'beat' | 'bar' | 'section';

/** The felt pulse per bar: 4/4 → 4, 3/4 → 3, 6/8 → 2, 12/8 → 4. */
export function beatsPerBar([num, den]: [number, number]): number {
  return den === 8 && num % 3 === 0 ? num / 3 : num;
}

/** Index of the beat nearest to t (beats sorted). */
export function nearestBeat(beats: number[], t: number): number {
  let lo = 0;
  let hi = beats.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(beats[lo - 1]! - t) <= Math.abs(beats[lo]! - t)) return lo - 1;
  return lo;
}

/** Downbeat times, every `bpb` beats from the beat nearest `beatOne`, in both directions. */
export function downbeatsFrom(beats: number[], beatOne: number, bpb: number): number[] {
  if (!beats.length) return [];
  const i0 = nearestBeat(beats, beatOne);
  const first = ((i0 % bpb) + bpb) % bpb;
  const out: number[] = [];
  for (let i = first; i < beats.length; i += bpb) out.push(beats[i]!);
  return out;
}

/** Bar and beat (1-based) at time t. Bars before beat one count 0, −1… (pickup). */
export function barBeat(beats: number[], beatOneTime: number, bpb: number, t: number): { bar: number; beat: number } | null {
  if (beats.length < 2) return null;
  // Index of the last beat at or before t (allow a hair of slack for floating point).
  let i = nearestBeat(beats, t);
  if (beats[i]! > t + 1e-3) i--;
  if (i < 0) return null;
  const one = nearestBeat(beats, beatOneTime);
  const rel = i - one;
  const bar = Math.floor(rel / bpb) + 1;
  const beat = (((rel % bpb) + bpb) % bpb) + 1;
  return { bar, beat };
}

export function snapTime(
  t: number,
  mode: SnapMode,
  ctx: { beats?: number[]; downbeats?: number[]; sections?: Section[] },
): number {
  let list: number[] | undefined;
  if (mode === 'beat') list = ctx.beats;
  else if (mode === 'bar') list = ctx.downbeats;
  else if (mode === 'section') list = ctx.sections?.flatMap((s) => [s.start, s.end]);
  if (!list?.length) return t;
  const sorted = mode === 'section' ? [...new Set(list)].sort((a, b) => a - b) : list;
  return sorted[nearestBeat(sorted, t)]!;
}

export type TempoFactor = 'half' | 'double' | 'third' | 'triple';

/** Halve/third (keep every 2nd/3rd beat, on the phase that includes beat one) or double/triple (subdivide). */
export function retempo(beats: number[], how: TempoFactor, beatOne: number): number[] {
  const factor = { half: 0.5, double: 2, third: 1 / 3, triple: 3 }[how];
  if (beats.length < 2) return beats;
  if (factor === 2 || factor === 3) {
    const out: number[] = [];
    for (let i = 0; i < beats.length; i++) {
      out.push(beats[i]!);
      const next = beats[i + 1];
      if (next !== undefined) for (let k = 1; k < factor; k++) out.push(round3(beats[i]! + ((next - beats[i]!) * k) / factor));
    }
    return out;
  }
  const step = factor === 0.5 ? 2 : 3;
  const phase = nearestBeat(beats, beatOne) % step;
  return beats.filter((_, i) => i % step === phase);
}

/** A steady grid at `bpm` through `anchor`, covering [0, duration]. */
export function uniformGrid(bpm: number, anchor: number, duration: number): number[] {
  const p = 60 / bpm;
  const first = anchor - Math.floor(anchor / p) * p;
  const out: number[] = [];
  for (let t = first; t <= duration + 1e-9; t += p) out.push(round3(t));
  return out;
}

/** Tempo and phase from taps: least-squares fit of tap time against tap number. */
export function fitTaps(taps: number[]): { bpm: number; first: number } | null {
  if (taps.length < 4) return null;
  // Number the taps by rounding intervals to the median period, so a missed tap doesn't break the fit.
  const iv = taps.slice(1).map((t, i) => t - taps[i]!).sort((a, b) => a - b);
  const med = iv[Math.floor(iv.length / 2)]!;
  if (!(med > 0.2 && med < 2)) return null;
  const idx = [0];
  for (let i = 1; i < taps.length; i++) idx.push(idx[i - 1]! + Math.max(1, Math.round((taps[i]! - taps[i - 1]!) / med)));
  const n = taps.length;
  const mx = idx.reduce((a, b) => a + b, 0) / n;
  const my = taps.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (idx[i]! - mx) * (taps[i]! - my);
    den += (idx[i]! - mx) ** 2;
  }
  const period = num / den;
  return { bpm: Math.round((600 / period)) / 10, first: round3(my - period * mx) };
}

export function shiftGrid(beats: number[], dt: number): number[] {
  return beats.map((b) => round3(b + dt));
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Recompute analysis.downbeats from the beat-one time and time signature. */
export function withDownbeats(p: Project): Project {
  const a = p.analysis;
  if (!a) return p;
  return { ...p, analysis: { ...a, downbeats: downbeatsFrom(a.beats, p.downbeatOffset, beatsPerBar(p.timeSignature)) } };
}

export const GROUP_COLORS = ['#4f7cff', '#ff4f6d', '#2bb5a0', '#e8c547', '#9b6bff', '#ff8a3d', '#2ec5e8', '#43c46b'];

export function groupColor(g: string): string {
  return GROUP_COLORS[(g.charCodeAt(0) - 65) % GROUP_COLORS.length] ?? GROUP_COLORS[0]!;
}

/** Turn suggestions into tiled, unaccepted sections covering [0, duration]. */
export function suggestionSections(
  list: { start: number; end: number; group?: string; label?: SectionLabel }[],
  duration: number,
): Section[] {
  const sorted = [...list].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  if (!sorted.length) return [];
  return sorted.map((s, i) => {
    const start = i === 0 ? 0 : s.start;
    const end = i === sorted.length - 1 ? duration : sorted[i + 1]!.start;
    const label = s.label ?? 'custom';
    return {
      id: uid(),
      label,
      start,
      end,
      color: s.label ? LABEL_COLORS[label] : groupColor(s.group ?? 'A'),
      themeIds: [],
      intensity: 50,
      accepted: false,
      group: s.group,
    };
  });
}

/** Read an allin1 (github.com/mir-aidj/all-in-one) result: one object, or an array of them. */
export function parseAllin1(raw: unknown): { bpm: number; beats: number[]; downbeats: number[]; segments: { start: number; end: number; label: SectionLabel }[] } {
  const o = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | undefined;
  if (!o || !Array.isArray(o.beats) || !Array.isArray(o.segments)) throw new Error('This is not an allin1 result (it needs "beats" and "segments").');
  const map: Record<string, SectionLabel> = {
    intro: 'intro', verse: 'verse', chorus: 'chorus', bridge: 'bridge', inst: 'instrumental', solo: 'instrumental',
    outro: 'outro', break: 'breakdown', start: 'intro', end: 'outro',
  };
  const segments = (o.segments as { start: number; end: number; label: string }[])
    .filter((s) => typeof s.start === 'number' && typeof s.end === 'number')
    .map((s) => ({ start: s.start, end: s.end, label: map[String(s.label).toLowerCase()] ?? 'custom' }));
  // Merge silence markers ("start"/"end") into their neighbours when they're tiny.
  const merged = segments.filter((s, i) => !(s.end - s.start < 2 && (i === 0 || i === segments.length - 1) && segments.length > 1));
  return {
    bpm: typeof o.bpm === 'number' ? o.bpm : 0,
    beats: (o.beats as number[]).filter((b) => typeof b === 'number'),
    downbeats: Array.isArray(o.downbeats) ? (o.downbeats as number[]) : [],
    segments: merged,
  };
}

export type { Analysis };
