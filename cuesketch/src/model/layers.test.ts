import { describe, expect, it } from 'vitest';
import { addLayer, addMarker, copyToRepeats, deleteLayer, linkSection, repeatsOf, setLabel, splitAt, updateLayer, updateMarker, visibleMarkers } from './ops';
import { migrate, newProject } from './project';
import type { Project } from './types';

const D = 120;
const asset = { sha256: 'x', name: 'a.wav', mime: 'audio/wav', durationSec: D, sampleRate: 44100, bytes: 1 };

/** Intro 0–10 | Chorus 10–40 | Verse 40–70 | Chorus 70–100 | Outro 100–120 */
function song(): Project {
  let p = newProject(asset);
  for (const t of [10, 40, 70, 100]) p = splitAt(p, t, D).project;
  const [, c1, v, c2] = p.sections;
  p = setLabel(p, c1!.id, 'chorus');
  p = setLabel(p, v!.id, 'verse');
  p = setLabel(p, c2!.id, 'chorus');
  return p;
}

describe('marker layers', () => {
  it('add, colour, hide, delete keeping or dropping markers', () => {
    let p = song();
    const a = addLayer(p, { name: 'Snare' });
    p = a.project;
    const b = addLayer(p, { name: 'Blinders' });
    p = b.project;
    expect(p.layers.map((l) => l.name)).toEqual(['Snare', 'Blinders']);
    expect(p.layers[0]!.color).not.toBe(p.layers[1]!.color);
    const m = addMarker(p, 12, 'hit', D);
    p = updateMarker(m.project, m.id, { layerId: a.id });
    p = addMarker(p, 13, 'hit', D).project;
    p = updateLayer(p, a.id, { hidden: true });
    expect(visibleMarkers(p).length).toBe(1);
    expect(deleteLayer(p, a.id, true).markers.length).toBe(1);
    const kept = deleteLayer(p, a.id, false);
    expect(kept.markers.length).toBe(2);
    expect(kept.markers.every((x) => !x.layerId)).toBe(true);
  });

  it('old projects load with no layers', () => {
    const p: Record<string, unknown> = { ...song(), schema: 1 };
    delete p.layers;
    expect(migrate(p).layers).toEqual([]);
  });

  it('repeats are same-type or linked sections', () => {
    let p = song();
    const [intro, c1, , c2, outro] = p.sections;
    expect(repeatsOf(p, c1!).map((s) => s.id)).toEqual([c2!.id]);
    p = linkSection(p, outro!.id, intro!.id);
    expect(repeatsOf(p, p.sections[0]!).map((s) => s.id)).toEqual([outro!.id]);
  });

  it('copies a marker to every repeat by seconds, keeping its layer and label, once', () => {
    let p = song();
    const L = addLayer(p, { name: 'Snare' });
    const m = addMarker(L.project, 13.5, 'hit', D);
    p = updateMarker(m.project, m.id, { layerId: L.id, label: 'Big hit' });
    const r = copyToRepeats(p, m.id);
    expect(r.added).toBe(1);
    const copy = r.project.markers.find((x) => x.id !== m.id)!;
    expect(copy.time).toBeCloseTo(73.5, 3);
    expect(copy).toMatchObject({ layerId: L.id, label: 'Big hit', kind: 'hit' });
    expect(copyToRepeats(r.project, m.id).added).toBe(0);
  });

  it('with a beat grid, copies by beats so tempo drift is followed', () => {
    let p = song();
    // 120 BPM until 60 s, then 100 BPM: the second chorus's beats are further apart.
    const beats: number[] = [];
    for (let t = 0; t < 60; t += 0.5) beats.push(t);
    for (let t = 60; t <= D; t += 0.6) beats.push(+t.toFixed(3));
    p = { ...p, analysis: { engine: 't', bpm: 120, bpmConfidence: 1, beats, energy: { hopSec: 0.1, values: [] } } };
    const m = addMarker(p, 12, 'hit', D); // 4 beats into chorus 1
    const r = copyToRepeats(m.project, m.id);
    const copy = r.project.markers.find((x) => x.id !== m.id)!;
    expect(copy.time).toBeCloseTo(70 + 4 * 0.6, 2); // 4 beats into chorus 2 at the slower tempo
  });
});
