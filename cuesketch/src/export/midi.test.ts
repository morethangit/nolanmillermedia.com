import { describe, expect, it } from 'vitest';
import { splitAt } from '../model/ops';
import { newProject } from '../model/project';
import type { Project } from '../model/types';
import { deskOf } from './desk';
import { toMidi } from './midi';

const asset = { sha256: 'x', name: 'a.wav', mime: 'audio/wav', durationSec: 60, sampleRate: 44100, bytes: 1 };

/** A minimal reader: the marker texts with their times in seconds, using the file's tempo. */
function readMarkers(b: Uint8Array): { t: number; text: string }[] {
  const ppq = (b[12]! << 8) | b[13]!;
  let i = 14;
  const out: { t: number; text: string }[] = [];
  let usPerBeat = 500000;
  const vlq = () => {
    let n = 0;
    for (;;) {
      const c = b[i++]!;
      n = (n << 7) | (c & 0x7f);
      if (!(c & 0x80)) return n;
    }
  };
  const len = (b[i + 4]! << 24) | (b[i + 5]! << 16) | (b[i + 6]! << 8) | b[i + 7]!;
  const end = i + 8 + len;
  i += 8;
  let tick = 0;
  while (i < end) {
    tick += vlq();
    const st = b[i++]!;
    if (st === 0xff) {
      const type = b[i++]!;
      const n = vlq();
      const data = b.slice(i, i + n);
      i += n;
      if (type === 0x51) usPerBeat = (data[0]! << 16) | (data[1]! << 8) | data[2]!;
      if (type === 0x06) out.push({ t: (tick / ppq) * (usPerBeat / 1e6), text: new TextDecoder().decode(data) });
    } else i += 2;
  }
  return out;
}

describe('MIDI export', () => {
  it('puts a marker at each cue, at the right time for the tempo', () => {
    let p: Project = newProject(asset);
    p = splitAt(p, 20, 60).project;
    p = { ...p, analysis: { bpm: 128, beats: [], energy: { hopSec: 0.1, values: [] } } as unknown as Project['analysis'] };
    p = { ...p, markers: [{ id: 'm', time: 33.3, kind: 'fx', label: 'Phaser', duration: 4 }] };
    const bytes = toMidi(p, deskOf(p));
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    const marks = readMarkers(bytes);
    expect(marks.map((m) => m.text)).toEqual(['Q1 · Intro', 'Q2 · Verse', 'Phaser']);
    expect(marks[1]!.t).toBeCloseTo(20, 2);
    expect(marks[2]!.t).toBeCloseTo(33.3, 2);
  });
});
