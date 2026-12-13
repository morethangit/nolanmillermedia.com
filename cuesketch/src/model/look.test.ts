import { describe, expect, it } from 'vitest';
import { PRESET_PALETTES, PRESET_THEMES } from '../color/presets';
import { addMarker, deletePalette, ensurePalette, linkSection, lookAt, roleColor, setLook, splitAt, toggleTheme, updateMarker } from './ops';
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
  it('linked sections share one look; editing a repeat edits the original', () => {
    let p = song();
    const [a, , c] = p.sections;
    p = linkSection(p, c!.id, a!.id);
    p = ensurePalette(p, warm);
    p = setLook(p, [c!.id], { paletteId: warm.id, intensity: 90 });
    expect(p.sections[0]!.paletteId).toBe(warm.id);
    expect(p.sections[0]!.intensity).toBe(90);
    expect(lookAt(p, 50).palette?.id).toBe(warm.id);
    // Unlink: keeps a copy, then diverges.
    p = linkSection(p, c!.id, null);
    expect(p.sections[2]!.paletteId).toBe(warm.id);
    p = setLook(p, [c!.id], { intensity: 10 });
    expect(p.sections[0]!.intensity).toBe(90);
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

  it('change markers override the section palette until the section ends; hits flash', () => {
    let p = ensurePalette(ensurePalette(song(), warm), cold);
    p = setLook(p, [p.sections[0]!.id, p.sections[1]!.id], { paletteId: warm.id });
    let r = addMarker(p, 10, 'change', 60);
    p = updateMarker(r.project, r.id, { paletteId: cold.id });
    r = addMarker(p, 30, 'hit', 60);
    p = updateMarker(r.project, r.id, { paletteId: cold.id });
    expect(lookAt(p, 5).palette?.id).toBe(warm.id);
    expect(lookAt(p, 15).palette?.id).toBe(cold.id);
    expect(lookAt(p, 25).palette?.id).toBe(warm.id); // next section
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
