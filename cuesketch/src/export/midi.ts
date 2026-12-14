// A Standard MIDI File (format 1) of the cue sheet for a DAW: a marker for every row, and on a second track a note
// per executor (spans held for their length), so the cues line up with the song when both start together.
import type { DeskSettings, Project } from '../model/types';
import { buildRows, visibleRows } from './desk';

const PPQ = 480;

function vlq(n: number): number[] {
  n = Math.max(0, Math.round(n));
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s: string) => [...new TextEncoder().encode(s.slice(0, 120))];

type Ev = { tick: number; bytes: number[]; order: number };

function track(events: Ev[], name: string): number[] {
  const evs = [{ tick: 0, bytes: [0xff, 0x03, ...vlq(text(name).length), ...text(name)], order: -1 }, ...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const data: number[] = [];
  let last = 0;
  for (const e of evs) {
    data.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  data.push(0, 0xff, 0x2f, 0x00);
  return [0x4d, 0x54, 0x72, 0x6b, ...u32(data.length), ...data];
}

/** The song's tempo for the file: the analysed BPM, else 120. Ticks then match seconds exactly. */
export function midiTempo(p: Project): number {
  const bpm = p.analysis?.bpm;
  return bpm && bpm > 20 && bpm < 400 ? bpm : 120;
}

export function toMidi(p: Project, desk: DeskSettings): Uint8Array {
  const bpm = midiTempo(p);
  const tick = (t: number) => Math.round((t * bpm * PPQ) / 60);
  const rows = visibleRows(buildRows(p, desk), desk);
  const usPerBeat = Math.round(60_000_000 / bpm);
  const [num, den] = p.timeSignature;

  const conductor: Ev[] = [
    { tick: 0, bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 255, (usPerBeat >> 8) & 255, usPerBeat & 255], order: 0 },
    { tick: 0, bytes: [0xff, 0x58, 0x04, num, Math.round(Math.log2(den)), 24, 8], order: 0 },
    ...rows.map((r, i) => {
      const label = [r.cue && `Q${r.cue}`, r.event, r.role === 'exec' && r.exec ? `${r.exec} ${r.action}`.trim() : ''].filter(Boolean).join(' · ');
      const t = text(label);
      return { tick: tick(r.t), bytes: [0xff, 0x06, ...vlq(t.length), ...t], order: i + 1 };
    }),
  ];

  // One note per executor or role, from C3 up, so each gets its own row in a piano roll.
  const notes: Ev[] = [];
  const keyOf = new Map<string, number>();
  for (const r of rows) {
    const k = r.role === 'main' ? 'main' : `${r.role}:${r.exec || r.type}`;
    if (!keyOf.has(k)) keyOf.set(k, Math.min(127, 48 + keyOf.size));
    const note = keyOf.get(k)!;
    const start = tick(r.t);
    const end = Math.max(start + PPQ / 4, r.end !== undefined && r.source === 'marker' ? tick(r.end) : start + PPQ / 4);
    notes.push({ tick: start, bytes: [0x90, note, 100], order: 1 }, { tick: end, bytes: [0x80, note, 0], order: 0 });
  }

  const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 1, 0, 2, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...header, ...track(conductor, p.title), ...track(notes, 'Cues')]);
}
