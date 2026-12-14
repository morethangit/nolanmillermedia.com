import { describe, expect, it } from 'vitest';
import { mergeView, migrate, NewerSchemaError, newProject, newProjectDoc, newSong, sectionNames, viewOf } from './project';
import {
  addMarker, deleteSection, effectiveLook, linkSection, mergeWithNext, moveBoundary, nextMarker, prevMarker,
  sectionAt, setLabel, splitAt, updateMarker, updateSection,
} from './ops';
import type { Project } from './types';

const D = 200;
const base = (): Project =>
  newProject({ sha256: 'x', name: 'Song.wav', mime: 'audio/wav', durationSec: D, sampleRate: 44100, bytes: 1 });

function tiled(p: Project) {
  const s = [...p.sections].sort((a, b) => a.start - b.start);
  if (!s.length) return true;
  return s[0]!.start === 0 && s.at(-1)!.end === D && s.every((x, i) => i === 0 || x.start === s[i - 1]!.end);
}

describe('sections', () => {
  it('first split makes Intro | Verse covering the song', () => {
    const { project: p, id } = splitAt(base(), 20, D);
    expect(p.sections.map((s) => [s.label, s.start, s.end])).toEqual([['intro', 0, 20], ['verse', 20, D]]);
    expect(id).toBe(p.sections[1]!.id);
    expect(tiled(p)).toBe(true);
  });

  it('splits inside a section and keeps the tiling', () => {
    let p = splitAt(base(), 20, D).project;
    p = splitAt(p, 60, D).project;
    p = splitAt(p, 100, D).project;
    expect(p.sections.map((s) => s.start)).toEqual([0, 20, 60, 100]);
    expect(tiled(p)).toBe(true);
    expect(splitAt(p, 60.1, D).project).toBe(p); // too close to an edge
  });

  it('merges, deletes and moves boundaries', () => {
    let p = splitAt(base(), 20, D).project;
    p = splitAt(p, 60, D).project;
    const [a, b, c] = p.sections;
    p = moveBoundary(p, a!.id, 30);
    expect(p.sections.map((s) => s.start)).toEqual([0, 30, 60]);
    expect(moveBoundary(p, a!.id, 100).sections[1]!.start).toBeCloseTo(60 - 0.25); // clamped
    const m = mergeWithNext(p, b!.id);
    expect(m.project.sections.map((s) => [s.start, s.end])).toEqual([[0, 30], [30, D]]);
    const last = mergeWithNext(p, c!.id); // last merges backward
    expect(last.project.sections.map((s) => s.end)).toEqual([30, D]);
    const d = deleteSection(p, a!.id); // first: next takes its time
    expect(d.sections[0]!.start).toBe(0);
    expect(tiled(d)).toBe(true);
    expect(deleteSection(deleteSection(d, d.sections[0]!.id), d.sections[1]!.id).sections).toEqual([]);
  });

  it('numbers repeated labels and follows label colours', () => {
    let p = splitAt(base(), 20, D).project;
    p = splitAt(p, 60, D).project;
    p = splitAt(p, 100, D).project;
    const ids = p.sections.map((s) => s.id);
    p = setLabel(p, ids[1]!, 'chorus');
    p = setLabel(p, ids[3]!, 'chorus');
    const names = sectionNames(p.sections);
    expect(ids.map((i) => names.get(i))).toEqual(['Intro', 'Chorus 1', 'Verse', 'Chorus 2']);
    expect(p.sections[1]!.color).toBe('#ff4f6d');
    p = updateSection(p, ids[3]!, { color: '#123456' });
    p = setLabel(p, ids[3]!, 'bridge');
    expect(p.sections[3]!.color).toBe('#123456'); // custom colour survives
  });

  it('links a repeat and resolves its look; no cycles', () => {
    let p = splitAt(base(), 20, D).project;
    p = splitAt(p, 60, D).project;
    const [a, b, c] = p.sections.map((s) => s.id) as [string, string, string];
    p = updateSection(p, a, { intensity: 90, intensityEnd: 100 });
    p = linkSection(p, b, a);
    p = linkSection(p, c, b);
    expect(effectiveLook(p.sections, p.sections[2]!)).toMatchObject({ intensity: 90, intensityEnd: 100 });
    expect(linkSection(p, a, c)).toBe(p); // would loop
    expect(deleteSection(p, a).sections.find((s) => s.id === b)!.linkedTo).toBeUndefined();
  });
});

describe('markers', () => {
  it('adds in order, anchors to sections and jumps', () => {
    let p = splitAt(base(), 20, D).project;
    let r = addMarker(p, 50, 'hit', D);
    p = r.project;
    p = addMarker(p, 10, 'cue', D).project;
    p = addMarker(p, 500, 'idea', D).project; // clamped to the end
    expect(p.markers.map((m) => m.time)).toEqual([10, 50, D]);
    const m = p.markers.find((x) => x.id === r.id)!;
    expect(m.sectionId).toBe(p.sections[1]!.id);
    expect(m.offset).toBe(30);
    expect(nextMarker(p.markers, 10)!.time).toBe(50);
    expect(prevMarker(p.markers, 50)!.time).toBe(10);
    expect(prevMarker(p.markers, 10)).toBeUndefined();
    p = updateMarker(p, r.id, { time: 5 });
    expect(p.markers[0]!.id).toBe(r.id);
    expect(p.markers[0]!.sectionId).toBe(p.sections[0]!.id);
    expect(sectionAt(p.sections, 20)!.id).toBe(p.sections[1]!.id);
  });
});

describe('migrate', () => {
  const asset = { sha256: 'x', name: 'Song.wav', mime: 'audio/wav', durationSec: D, sampleRate: 44100, bytes: 1 };
  it('accepts current, refuses newer and junk', () => {
    const d = newProjectDoc(asset);
    expect(migrate(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(() => migrate({ ...d, schema: 3 })).toThrow(NewerSchemaError);
    expect(() => migrate({ hello: 1 })).toThrow(/Not a CueSketch/);
    expect(() => migrate({ ...d, songs: [] })).toThrow(/no songs/);
    expect(() => migrate(null)).toThrow();
  });
  it('wraps a schema-1 (one song) project as a project with one song', () => {
    const v1 = {
      schema: 1, id: 'p1', title: 'Way Maker', artist: 'Sinach', createdAt: 'a', updatedAt: 'b', timeSignature: [6, 8], downbeatOffset: 0.4,
      audio: { mix: asset, stems: [] }, sections: [{ id: 's', label: 'verse', start: 0, end: D, color: '#fff' }], markers: [],
      palettes: [{ id: 'pal', name: 'P', source: 'manual', colors: [] }], themes: [],
    };
    const d = migrate(v1);
    expect(d.schema).toBe(2);
    expect(d.title).toBe('Way Maker');
    expect(d.songs).toHaveLength(1);
    expect(d.songs[0]).toMatchObject({ id: 'p1', title: 'Way Maker', artist: 'Sinach', timeSignature: [6, 8], downbeatOffset: 0.4 });
    expect(d.songs[0]!.sections[0]).toMatchObject({ themeIds: [], intensity: 50, accepted: true });
    expect(d.palettes).toHaveLength(1);
    expect(d.layers).toEqual([]);
    expect(d.currentSongId).toBe('p1');
  });
  it('the editor view round-trips, and edits land in the right song with shared palettes', () => {
    let d = newProjectDoc(asset, 'Sunday set');
    d = { ...d, songs: [...d.songs, newSong({ ...asset, sha256: 'y', name: 'Second.wav' })] };
    const second = d.songs[1]!.id;
    expect(mergeView(d, viewOf(d))).toEqual(d);
    let v = viewOf(d, second);
    expect(v.title).toBe('Second');
    expect(v.projectTitle).toBe('Sunday set');
    v = splitAt(v, 50, D).project;
    v = { ...v, palettes: [{ id: 'pal', name: 'P', source: 'manual', colors: [] }] };
    d = mergeView(d, v);
    expect(d.songs[0]!.sections).toHaveLength(0);
    expect(d.songs[1]!.sections).toHaveLength(2);
    expect(viewOf(d, d.songs[0]!.id).palettes).toHaveLength(1);
    expect(d.currentSongId).toBe(second);
  });
});

import { latencyFromTaps } from '../audio/latency';
describe('latency calibration', () => {
  it('takes the median offset and ignores stray taps', () => {
    const clicks = Array.from({ length: 12 }, (_, i) => i * 0.6);
    const taps = clicks.map((c, i) => c + 0.08 + (i % 3) * 0.01).concat([3.0]); // one stray
    expect(latencyFromTaps(taps, clicks)).toBeCloseTo(90, 0);
    expect(latencyFromTaps([0.1], clicks)).toBeNull();
  });
});
