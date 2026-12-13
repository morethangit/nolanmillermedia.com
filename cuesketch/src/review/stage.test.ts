import { describe, expect, it } from 'vitest';
import { PRESET_PALETTES, PRESET_THEMES } from '../color/presets';
import { ensurePalette, setLook, splitAt } from '../model/ops';
import { newProject } from '../model/project';
import type { Project } from '../model/types';
import { stageFrame } from './stage';

const asset = { sha256: 'x', name: 'a.wav', mime: 'audio/wav', durationSec: 60, sampleRate: 44100, bytes: 1 };
const names = new Map<string, string>();
const theme = (id: string) => PRESET_THEMES.find((t) => t.id === `preset:${id}` || t.id === id || t.name.toLowerCase() === id)!;

function planned(motion?: string): Project {
  let p = splitAt(newProject(asset), 30, 60).project;
  p = { ...p, sections: p.sections.map((s) => ({ ...s, accepted: true })) };
  const pal = PRESET_PALETTES[0]!;
  p = ensurePalette(p, pal);
  const id = p.sections[0]!.id;
  p = setLook(p, [id], { paletteId: pal.id, intensity: 80, themeIds: motion ? [theme(motion).id] : [] });
  if (motion) p = { ...p, themes: [...p.themes, theme(motion)] };
  // A steady 120 BPM grid.
  p = { ...p, analysis: { beats: Array.from({ length: 120 }, (_, i) => i * 0.5), energy: { hopSec: 0.1, values: [] } } as unknown as Project['analysis'] };
  return p;
}

describe('stage preview', () => {
  it('uses the section look, and goes dark where there is no section', () => {
    const f = stageFrame(planned(), 10, names);
    expect(f.level).toBeCloseTo(0.8);
    expect(f.intensity).toBe(80);
    expect(f.palette).toBe(PRESET_PALETTES[0]!.name);
    const p = { ...planned(), sections: [] };
    expect(stageFrame(p, 10, names).level).toBe(0);
  });

  it('pulse breathes on the beat; strobe is on only at the start of each beat', () => {
    const pulse = planned('pulse');
    expect(stageFrame(pulse, 10.0, names).level).toBeGreaterThan(stageFrame(pulse, 10.4, names).level);
    const strobe = planned('strobe');
    expect(stageFrame(strobe, 10.05, names).level).toBeCloseTo(0.8);
    expect(stageFrame(strobe, 10.3, names).level).toBeLessThan(0.2);
  });

  it('chase lights one beam per beat; reduced motion keeps it steady', () => {
    const p = planned('chase');
    const lit = (t: number) => stageFrame(p, t, names).beams.findIndex((b) => b.level > 0.5);
    expect(lit(10.1)).not.toBe(lit(10.6));
    expect(stageFrame(p, 10.1, names, true).beams.every((b) => b.level > 0.5)).toBe(true);
  });
});
