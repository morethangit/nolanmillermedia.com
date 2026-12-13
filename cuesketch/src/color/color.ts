// Colour maths for palettes: OKLCH (perceptual) conversions, harmonies, names and text contrast.
import { clampChroma, converter, formatHex, modeOklab, modeOklch, modeRgb, useMode, type Oklch } from 'culori/fn';

useMode(modeRgb);
useMode(modeOklab);
useMode(modeOklch);
const toOklch = converter('oklch');
const toOklab = converter('oklab');

export type Lch = { l: number; c: number; h: number };

export function normHex(hex: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  return `#${h.toLowerCase()}`;
}

export function lch(hex: string): Lch {
  const o = toOklch(hex) ?? { l: 0, c: 0, h: 0 };
  return { l: o.l, c: o.c, h: o.h ?? 0 };
}

export function fromLch({ l, c, h }: Lch): string {
  const col: Oklch = { mode: 'oklch', l: Math.min(1, Math.max(0, l)), c: Math.max(0, c), h: ((h % 360) + 360) % 360 };
  return formatHex(clampChroma(col, 'oklch'));
}

export function oklab(hex: string): [number, number, number] {
  const o = toOklab(hex) ?? { l: 0, a: 0, b: 0 };
  return [o.l, o.a, o.b];
}

/** Perceptual distance (ΔE in OKLab, roughly 0–1). */
export function distance(a: string, b: string): number {
  const [l1, a1, b1] = oklab(a);
  const [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

export const HARMONIES = ['complementary', 'analogous', 'triadic', 'split', 'tetradic', 'shades'] as const;
export type Harmony = (typeof HARMONIES)[number];
export const HARMONY_NAMES: Record<Harmony, string> = {
  complementary: 'Complementary',
  analogous: 'Analogous',
  triadic: 'Triadic',
  split: 'Split complementary',
  tetradic: 'Square',
  shades: 'Shades',
};

/** Colours that go with `base`, base first. Hue rotations in OKLCH keep perceived lightness steady. */
export function harmony(base: string, kind: Harmony): string[] {
  const b = lch(base);
  const rot = (d: number, dl = 0) => fromLch({ ...b, h: b.h + d, l: b.l + dl });
  switch (kind) {
    case 'complementary':
      return [base, rot(180), rot(0, 0.25), rot(180, -0.2)];
    case 'analogous':
      return [rot(-30), base, rot(30), rot(60)];
    case 'triadic':
      return [base, rot(120), rot(240)];
    case 'split':
      return [base, rot(150), rot(210)];
    case 'tetradic':
      return [base, rot(90), rot(180), rot(270)];
    case 'shades':
      return [fromLch({ ...b, l: 0.92, c: b.c * 0.3 }), fromLch({ ...b, l: 0.75 }), base, fromLch({ ...b, l: 0.4 })];
  }
}

/** Black or white, whichever reads better on `hex`. */
export function textOn(hex: string): '#000' | '#fff' {
  return lch(hex).l > 0.66 ? '#000' : '#fff';
}

/** A short descriptive name ("deep blue", "pale amber", "white") for palettes that have none. */
export function describe(hex: string): string {
  const { l, c, h } = lch(hex);
  if (c < 0.03) return l > 0.9 ? 'white' : l < 0.2 ? 'black' : l > 0.65 ? 'light grey' : 'grey';
  // OKLCH hue angles: red ≈ 25, orange ≈ 55, yellow ≈ 100, green ≈ 145, cyan ≈ 195, blue ≈ 265, magenta ≈ 330.
  const okHue = [
    [15, 'pink'], [40, 'red'], [62, 'orange'], [80, 'amber'], [108, 'yellow'], [128, 'lime'], [165, 'green'],
    [185, 'teal'], [215, 'cyan'], [245, 'sky blue'], [275, 'blue'], [300, 'indigo'], [320, 'violet'], [350, 'magenta'], [361, 'pink'],
  ] as const;
  const name = okHue.find(([lim]) => h < lim)![1];
  const tone = c < 0.08 ? (l > 0.7 ? 'pale ' : 'dusty ') : l < 0.45 ? 'deep ' : l > 0.85 ? 'light ' : '';
  return tone + name;
}

/** Most-used colours in an image, favouring vivid ones (what you'd put in a light). k-means in OKLab. */
export function extractPalette(rgba: Uint8ClampedArray, count = 5): string[] {
  const px: [number, number, number, number][] = []; // l, a, b, weight
  const step = Math.max(1, Math.floor(rgba.length / 4 / 12000));
  for (let i = 0; i < rgba.length; i += 4 * step) {
    if (rgba[i + 3]! < 128) continue;
    const hex = `#${[rgba[i]!, rgba[i + 1]!, rgba[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    const [l, a, b] = oklab(hex);
    const c = Math.hypot(a, b);
    px.push([l, a, b, 0.25 + c * 6]);
  }
  if (!px.length) return [];
  const k = Math.min(count + 3, px.length);
  // Seed with farthest-point sampling for stable, spread-out starting centres.
  const cent: number[][] = [px[0]!.slice(0, 3)];
  while (cent.length < k) {
    let best = 0;
    let bi = 0;
    for (let i = 0; i < px.length; i++) {
      let d = Infinity;
      for (const c of cent) d = Math.min(d, (px[i]![0] - c[0]!) ** 2 + (px[i]![1] - c[1]!) ** 2 + (px[i]![2] - c[2]!) ** 2);
      d *= px[i]![3];
      if (d > best) {
        best = d;
        bi = i;
      }
    }
    if (best === 0) break;
    cent.push(px[bi]!.slice(0, 3));
  }
  const weight = new Float64Array(cent.length);
  for (let it = 0; it < 12; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let bi = 0;
      let bd = Infinity;
      for (let j = 0; j < cent.length; j++) {
        const c = cent[j]!;
        const d = (p[0] - c[0]!) ** 2 + (p[1] - c[1]!) ** 2 + (p[2] - c[2]!) ** 2;
        if (d < bd) {
          bd = d;
          bi = j;
        }
      }
      const s = sum[bi]!;
      s[0]! += p[0] * p[3];
      s[1]! += p[1] * p[3];
      s[2]! += p[2] * p[3];
      s[3]! += p[3];
    }
    sum.forEach((s, j) => {
      if (s[3]! > 0) cent[j] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!];
      weight[j] = s[3]!;
    });
  }
  const ranked = cent
    .map((c, j) => ({ hex: formatHex({ mode: 'oklab', l: c[0]!, a: c[1]!, b: c[2]! }), w: weight[j]! }))
    .filter((c) => c.w > 0)
    .sort((a, b) => b.w - a.w);
  const out: string[] = [];
  for (const c of ranked) if (out.every((o) => distance(o, c.hex) > 0.08)) out.push(c.hex);
  return out.slice(0, count);
}
