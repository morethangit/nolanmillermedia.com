import { lookAt, roleColor } from '../model/ops';
import type { Project, Theme } from '../model/types';

export const BEAMS = [40, 88, 136, 184, 232, 280];

export type StageFrame = {
  back: string;
  front: string;
  accent: string;
  audience: string | null;
  level: number; // 0–1, after motion
  beams: { level: number; sway: number }[];
  flash: string | null;
  section: string | null;
  palette: string | null;
  themes: string[];
  intensity: number;
};

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where t sits between beats: the beat's index and 0–1 through it. Without a grid, assume 120 BPM. */
function beatAt(beats: number[] | undefined, t: number): { i: number; phase: number } {
  if (!beats || beats.length < 2) return { i: Math.floor(t * 2), phase: (t * 2) % 1 };
  let lo = 0;
  let hi = beats.length - 1;
  if (t < beats[0]!) return { i: 0, phase: 0 };
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (beats[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = beats[lo]!;
  const b = beats[lo + 1] ?? a + (a - (beats[lo - 1] ?? a - 0.5));
  return { i: lo, phase: Math.min(1, Math.max(0, (t - a) / Math.max(0.05, b - a))) };
}

/** What the preview shows at time t. Pure, so it can be tested. */
export function stageFrame(p: Project, t: number, names: Map<string, string>, still = false): StageFrame {
  const look = lookAt(p, t);
  const pal = look.palette;
  const base = look.section ? look.intensity / 100 : 0;
  const motion = still ? 'still' : (look.themes.find((x: Theme) => x.motion)?.motion ?? 'still');
  const { i, phase } = beatAt(p.analysis?.beats, t);
  let level = base;
  if (motion === 'pulse') level = base * (0.5 + 0.5 * (1 - phase) ** 2);
  // Strobe follows the beat (at most 3 flashes a second at 180 BPM), never faster.
  if (motion === 'strobe') level = phase < 0.3 ? base : base * 0.15;
  const beams = BEAMS.map((_, k) => ({
    level: motion === 'chase' ? (i % BEAMS.length === k ? level : level * 0.15) : level,
    sway: motion === 'slow' ? Math.sin(t * 0.6 + k * 0.9) * 26 : 0,
  }));
  const fallback = look.section?.color ?? '#808080';
  return {
    back: roleColor(pal, 'back') ?? fallback,
    front: roleColor(pal, 'front') ?? (pal ? fallback : '#d8d2c4'),
    accent: roleColor(pal, 'accent') ?? fallback,
    audience: roleColor(pal, 'audience') ?? null,
    level,
    beams,
    flash: look.flash ? (roleColor(look.flash, 'primary') ?? null) : null,
    section: look.section ? (names.get(look.section.id) ?? null) : null,
    palette: pal?.name ?? null,
    themes: look.themes.map((x) => x.name),
    intensity: look.section ? look.intensity : 0,
  };
}

