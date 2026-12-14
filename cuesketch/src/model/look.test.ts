import { describe, expect, it } from 'vitest';
import { PRESET_PALETTES, PRESET_THEMES } from '../color/presets';
import { addMarker, deletePalette, ensurePalette, intensityAt, linkSection, lookAt, looksOf, moveLookStart, removeLook, roleColor, setLook, setLookPalette, splitAt, splitLook, toggleTheme, updateMarker } from './ops';
import { looksFromSections } from './project';
import { newProject } from './project';
import type { Project } from './types';

const asset = { sha256: 'x', name: 'a.wav', mime: 'audio/wav', durationSec: 60, sampleRate: 44100, bytes: 1 };
function song(): Project {
  let p = newProject(asset);
  p = splitAt(p, 20, 60).project;
  p = splitAt(p, 40, 60).project;
  return p;
}
const [warm, cold] = [PRESET_PALETTES[0]!, PRESET_PALETTES[2]!];

describe('looks', () => {
  it('linked sections share themes and intensity; editing a repeat edits the original', () => {
    let p = song();
    const [a, , c] = p.sections;
    p = linkSection(p, c!.id, a!.id);
    p = setLook(p, [c!.id], { intensity: 90 });
    expect(p.sections[0]!.intensity).toBe(90);
    expect(lookAt(p, 50).intensity).toBe(90);
    p = linkSection(p, c!.id, null);
    p = setLook(p, [c!.id], { intensity: 10 });
    expect(p.sections[0]!.intensity).toBe(90);
  });

  it('intensity ramps from a start point to an end point', () => {
    let p = song();
    p = setLook(p, [p.sections[1]!.id], { intensity: 20, intensityEnd: 80 });
    expect(intensityAt(p.sections, 20)).toBe(20);
    expect(intensityAt(p.sections, 30)).toBe(50);
    expect(intensityAt(p.sections, 39.99)).toBe(80);
    expect(intensityAt(p.sections, 5)).toBe(50); // flat section
  });

  it('palette lane: one stretch to start, split, set, move, remove', () => {
    let p = ensurePalette(ensurePalette(song(), warm), cold);
    expect(looksOf(p)).toHaveLength(1);
    p = setLookPalette(p, [looksOf(p)[0]!.id], warm.id);
    expect(lookAt(p, 55).palette?.id).toBe(warm.id);
    const r = splitLook(p, 30);
    p = r.project;
    expect(looksOf(p)).toHaveLength(2);
    expect(lookAt(p, 35).palette?.id).toBe(warm.id); // keeps the palette
    p = setLookPalette(p, [r.id], cold.id);
    expect(lookAt(p, 29).palette?.id).toBe(warm.id);
    expect(lookAt(p, 31).palette?.id).toBe(cold.id);
    p = moveLookStart(p, r.id, 45);
    expect(lookAt(p, 40).palette?.id).toBe(warm.id);
    p = moveLookStart(p, looksOf(p)[0]!.id, 10); // the first always starts at 0
    expect(looksOf(p)[0]!.start).toBe(0);
    p = removeLook(p, looksOf(p)[0]!.id);
    expect(looksOf(p)).toEqual([{ id: r.id, start: 0, paletteId: cold.id }]);
    p = removeLook(p, r.id); // never removes the last one
    expect(looksOf(p)).toHaveLength(1);
    p = deletePalette(p, cold.id);
    expect(looksOf(p)[0]!.paletteId).toBeUndefined();
  });

  it('old per-section palettes become palette stretches', () => {
    const p = song();
    const secs = p.sections.map((s, i) => ({ ...s, paletteId: ['w', 'w', 'c'][i] }));
    const l = looksFromSections(secs);
    expect(l.map((r) => [r.start, r.paletteId])).toEqual([
      [0, 'w'],
      [40, 'c'],
    ]);
    expect(looksFromSections([])).toHaveLength(1);
  });

  it('themes toggle, presets join the project once', () => {
    let p = song();
    const id = p.sections[1]!.id;
    p = toggleTheme(p, [id], PRESET_THEMES[0]!);
    p = toggleTheme(p, [id], PRESET_THEMES[0]!);
    p = toggleTheme(p, [id], PRESET_THEMES[0]!);
    expect(p.themes.length).toBe(1);
    expect(lookAt(p, 25).themes.map((t) => t.name)).toEqual(['Warm']);
  });

  it('change markers override the palette until the next stretch; hits flash', () => {
    let p = ensurePalette(ensurePalette(song(), warm), cold);
    p = setLookPalette(p, [looksOf(p)[0]!.id], warm.id);
    const s2 = splitLook(p, 20);
    p = s2.project;
    let r = addMarker(p, 10, 'change', 60);
    p = updateMarker(r.project, r.id, { paletteId: cold.id });
    r = addMarker(p, 30, 'hit', 60);
    p = updateMarker(r.project, r.id, { paletteId: cold.id });
    expect(lookAt(p, 5).palette?.id).toBe(warm.id);
    expect(lookAt(p, 15).palette?.id).toBe(cold.id);
    expect(lookAt(p, 25).palette?.id).toBe(warm.id); // next stretch
    expect(lookAt(p, 30.1).flash?.id).toBe(cold.id);
    expect(lookAt(p, 31).flash).toBeUndefined();
    p = deletePalette(p, cold.id);
    expect(p.markers.every((m) => !m.paletteId)).toBe(true);
  });

  it('role colours fall back sensibly', () => {
    expect(roleColor(warm, 'back')).toBe('#ffb347');
    expect(roleColor(warm, 'front')).toBe('#fff1d6');
    const plain = { id: 'p', name: 'p', source: 'manual' as const, colors: [{ hex: '#ff0000' }, { hex: '#00ff00' }] };
    expect(roleColor(plain, 'back')).toBe('#ff0000');
    expect(roleColor(plain, 'accent')).toBe('#00ff00');
    expect(roleColor(plain, 'front')).toBe('#00ff00');
    expect(roleColor(plain, 'audience')).toBeUndefined();
  });
});
