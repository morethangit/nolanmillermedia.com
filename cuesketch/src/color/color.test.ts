import { describe, expect, it } from 'vitest';
import { describe as name, distance, extractPalette, harmony, lch, normHex, textOn } from './color';
import { PRESET_PALETTES } from './presets';

describe('colour', () => {
  it('normalises hex', () => {
    expect(normHex('F0A')).toBe('#ff00aa');
    expect(normHex('#12ab9C')).toBe('#12ab9c');
    expect(normHex('nope')).toBeNull();
  });
  it('complementary is opposite in OKLCH hue', () => {
    const [a, b] = harmony('#1f6fff', 'complementary');
    const d = Math.abs(lch(a!).h - lch(b!).h);
    expect(Math.min(d, 360 - d)).toBeGreaterThan(160);
    for (const kind of ['analogous', 'triadic', 'split', 'tetradic', 'shades'] as const) {
      for (const c of harmony('#ff7a1a', kind)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
  it('names and contrast', () => {
    expect(name('#ffffff')).toBe('white');
    expect(name('#1f3fff')).toMatch(/blue/);
    expect(name('#ff0000')).toMatch(/red/);
    expect(name('#ffa62b')).toMatch(/orange|amber/);
    expect(textOn('#ffffff')).toBe('#000');
    expect(textOn('#2b1b8f')).toBe('#fff');
  });
  it('extracts the main colours of an image, vivid first', () => {
    // 60% dark grey, 25% red, 15% blue.
    const n = 10000;
    const img = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const [r, g, b] = i < 6000 ? [40, 40, 40] : i < 8500 ? [230, 20, 30] : [20, 60, 240];
      img.set([r, g, b, 255], i * 4);
    }
    const pal = extractPalette(img, 4);
    expect(pal.length).toBe(3);
    expect(pal.some((c) => distance(c, '#e6141e') < 0.05)).toBe(true);
    expect(pal.some((c) => distance(c, '#143cf0') < 0.05)).toBe(true);
    expect(distance(pal[0]!, '#282828')).toBeGreaterThan(0.05); // red outranks the grey that covers more pixels
  });
  it('presets are valid', () => {
    for (const p of PRESET_PALETTES) {
      expect(p.colors.length).toBeGreaterThanOrEqual(2);
      expect(p.colors.length).toBeLessThanOrEqual(6);
      for (const c of p.colors) expect(normHex(c.hex)).toBe(c.hex);
    }
  });
});
