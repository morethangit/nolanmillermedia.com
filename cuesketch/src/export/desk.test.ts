import { describe, expect, it } from 'vitest';
import { addLayer, linkSection, splitAt } from '../model/ops';
import { newProject } from '../model/project';
import type { DeskSettings, Marker, Project } from '../model/types';

let n = 0;
const addMarker = (p: Project, m: Omit<Marker, 'id'>) => ({ project: { ...p, markers: [...p.markers, { id: `m${++n}`, ...m }] } });
import { buildRows, deskOf, feelSummary, sectionLooks, execEntries, fmtTc, parseTc, songOffset, toAudacityLabels, toCsv, toTsv, visibleRows } from './desk';

const asset = { sha256: 'x', name: 'a.wav', mime: 'audio/wav', durationSec: 60, sampleRate: 44100, bytes: 1 };

function song(): Project {
  let p = newProject(asset);
  p = splitAt(p, 20, 60).project;
  p = splitAt(p, 40, 60).project;
  p = { ...p, sections: p.sections.map((s) => ({ ...s, accepted: true })) };
  p = addLayer(p, { name: 'Blinders', color: '#ffcc00', kind: 'hit' }).project;
  const layer = p.layers[0]!.id;
  p = addMarker(p, { time: 25, kind: 'hit', label: '', layerId: layer }).project;
  p = addMarker(p, { time: 45, kind: 'hit', label: 'Big one', layerId: layer }).project;
  p = addMarker(p, { time: 30, kind: 'change', label: 'Drop to blue' }).project;
  p = addMarker(p, { time: 32, kind: 'idea', label: 'Maybe haze' }).project;
  return p;
}

describe('programming sheet rows', () => {
  it('numbers sections as cues and look changes as point cues', () => {
    const p = song();
    const rows = buildRows(p, deskOf(p));
    expect(rows.filter((r) => r.role === 'main').map((r) => [r.cue, Math.round(r.t)])).toEqual([['1', 0], ['2', 20], ['2.1', 30], ['3', 40]]);
  });

  it('maps layers to their executor, with the layer kind as the fallback', () => {
    let p = song();
    const layer = p.layers[0]!.id;
    const d = deskOf(p);
    p = { ...p, desk: { ...d, maps: { ...d.maps, [`layer:${layer}`]: { role: 'exec', exec: '1.101', action: 'Flash', description: 'Audience blinders' } } } };
    const hits = buildRows(p, deskOf(p)).filter((r) => r.type === 'Blinders');
    expect(hits.map((r) => [r.exec, r.action, r.event, r.desc])).toEqual([
      ['1.101', 'Flash', 'Blinders', 'Audience blinders'],
      ['1.101', 'Flash', 'Big one', 'Audience blinders'],
    ]);
    const ex = execEntries(p, deskOf(p));
    expect(ex.map((e) => [e.exec, e.name, e.times.length])).toEqual([['1.201', p.title, 4], ['1.101', 'Blinders', 2]]);
  });

  it('hits default to Go, and one marker can override its layer on the desk', () => {
    let p = song();
    const [m1, m2] = p.markers.filter((m) => m.kind === 'hit');
    expect(buildRows(p, deskOf(p)).find((r) => r.id === m1!.id)!.action).toBe('Go');
    p = { ...p, markers: p.markers.map((m) => (m.id === m2!.id ? { ...m, desk: { role: 'exec', exec: '1.105', action: 'Flash', description: '' } } : m)) };
    const rows = buildRows(p, deskOf(p));
    expect(rows.find((r) => r.id === m2!.id)).toMatchObject({ role: 'exec', exec: '1.105', action: 'Flash' });
    expect(rows.find((r) => r.id === m1!.id)!.action).toBe('Go');
  });

  it('ramped intensity and palette-lane splits inside a section', () => {
    let p = song();
    p = { ...p, sections: p.sections.map((s, i) => (i === 1 ? { ...s, intensity: 40, intensityEnd: 80 } : s)), palettes: [{ id: 'w', name: 'Warm', source: 'manual', colors: [{ hex: '#ff8800' }] }], looks: [{ id: 'a', start: 0 }, { id: 'b', start: 25.5, paletteId: 'w' }] };
    const rows = buildRows(p, deskOf(p));
    expect(rows.find((r) => r.cue === '2')!.intensity).toBe('40→80%');
    const pal = rows.find((r) => r.type === 'Palette change')!;
    expect([pal.role, Math.round(pal.t * 10) / 10, pal.palette?.name]).toEqual(['main', 25.5, 'Warm']);
  });

  it('notes linked repeats, hides roles not chosen, and leaves out omitted ones', () => {
    let p = song();
    p = linkSection(p, p.sections[2]!.id, p.sections[0]!.id);
    let d = deskOf(p);
    const rows = buildRows(p, d);
    expect(rows.find((r) => r.cue === '3')!.desc).toMatch(/Same look as cue 1/);
    expect(visibleRows(rows, d).some((r) => r.role === 'note')).toBe(true);
    d = { ...d, sheet: { ...d.sheet, showRole: ['main', 'exec'] } };
    expect(visibleRows(rows, d).some((r) => r.role === 'note')).toBe(false);
    d = { ...d, maps: { ...d.maps, 'kind:idea': { role: 'omit' } } };
    expect(buildRows(p, d).some((r) => r.event === 'Maybe haze')).toBe(false);
  });

  it('timecode: parse, format and a new hour per song', () => {
    expect(fmtTc(parseTc('01:00:00:00', 30) + 61.5, 30)).toBe('01:01:01:15');
    expect(fmtTc(3600 + 0.04, 25)).toBe('01:00:00:01');
    const d: DeskSettings = deskOf({});
    expect(songOffset(d, 2)).toBe(3 * 3600);
    expect(songOffset({ ...d, sheet: { ...d.sheet, hourPerSong: false } }, 2)).toBe(3600);
  });

  it('CSV quotes commas and formula-looking text; TSV and Audacity labels line up', () => {
    let p = song();
    p = addMarker(p, { time: 50, kind: 'cue', label: '=SUM(A1), "now"' }).project;
    const d = deskOf(p);
    const csv = toCsv([{ p, index: 0 }], d);
    expect(csv.split('\r\n')[0]).toBe('Cue,Time,Until,Bar,Section,Event,Exec,Action,Fade,Palette,Int.,Description,Notes');
    expect(csv).toContain('"=SUM(A1), ""now"""');
    const tsv = toTsv([{ p, index: 0 }], d).split('\n');
    expect(tsv[0]!.split('\t')).toHaveLength(13);
    const labels = toAudacityLabels(p, d).trim().split('\n');
    expect(labels[0]).toMatch(/^0\.000000\t0\.000000\tQ1 · Intro/);
  });

  it('looks: stage colours by role, feel, and a summary of the arc', () => {
    let p = song();
    p = {
      ...p,
      palettes: [{ id: 'w', name: 'Warm', source: 'manual', colors: [{ hex: '#ff8800', role: 'back' }, { hex: '#ffeecc', role: 'front' }, { hex: '#ffffff', role: 'audience' }] }],
      themes: [{ id: 't1', name: 'Huge', tags: ['mood'] }, { id: 't2', name: 'Pulse', tags: ['motion'], motion: 'pulse' }],
      sections: p.sections.map((s, i) => ({ ...s, intensity: [30, 90, 60][i]!, themeIds: i === 1 ? ['t1', 't2'] : [] })),
      looks: [{ id: 'l0', start: 0 }, { id: 'l1', start: 20, paletteId: 'w' }, { id: 'l2', start: 40 }],
    };
    const looks = sectionLooks(p, deskOf(p));
    expect(looks[1]!.colors).toEqual({ back: '#ff8800', front: '#ffeecc', accent: '#ff8800', audience: '#ffffff' });
    expect([looks[1]!.moods, looks[1]!.motion]).toEqual([['Huge'], 'Pulse']);
    expect(looks[0]!.colors).toEqual({});
    expect(looks[1]!.changes.map((c) => c.label)).toEqual(['Drop to blue']);
    expect(feelSummary(p, deskOf(p))).toMatch(/^Starts at 30% \(Intro\), peaks at 90% in .+, ends at 60%\. Mostly huge, pulse\. 1 palette across 3 sections\.$/);
  });
});
