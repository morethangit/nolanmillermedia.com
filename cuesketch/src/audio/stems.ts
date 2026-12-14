// Stems: names, colours, mixer gains, and making a mix from stems when none was supplied.
import type { Channel, Stem, StemKind } from '../model/types';

export const STEM_KINDS: StemKind[] = ['vocals', 'drums', 'bass', 'keys', 'guitar', 'other', 'click', 'custom'];
export const STEM_NAMES: Record<StemKind, string> = {
  vocals: 'Vocals', drums: 'Drums', bass: 'Bass', keys: 'Keys', guitar: 'Guitar', other: 'Other', click: 'Click / guide', custom: 'Stem',
};
export const STEM_COLORS: Record<StemKind, string> = {
  vocals: '#ff6fa8', drums: '#ffb020', bass: '#7c6cff', keys: '#3fb8ff', guitar: '#ff7a45', other: '#3ddc97', click: '#9aa3b5', custom: '#c4a7ff',
};

const PATTERNS: [StemKind, RegExp][] = [
  ['click', /\b(click|clic|metronome|guide|cues?|count|loop ?guide|tc|timecode)\b/i],
  ['vocals', /\b(vox|vocals?|voc|voice|lead ?vox|bgv|bvs?|choir|harmon(y|ies)|acapella|acappella|singer)\b/i],
  ['drums', /\b(drums?|kit|perc(ussion)?|kick|snare|hats?|cymbals?|toms?|overheads?|loops?)\b/i],
  ['bass', /\b(bass|sub|808)\b/i],
  ['keys', /\b(keys?|piano|synths?|pads?|organ|rhodes|wurli|strings?|orch|b3)\b/i],
  ['guitar', /\b(gtrs?|guitars?|eg|ag|acoustic|electric)\b/i],
  ['other', /\b(other|instr(umental)?|rest|accomp(animent)?|music|no ?vocals)\b/i],
];

/** A stem's kind from its file name ("03 Drums.wav", "Song_BGV.mp3"); "custom" if nothing matches. */
export function guessKind(name: string): StemKind {
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_\-.]+/g, ' ');
  for (const [kind, re] of PATTERNS) if (re.test(base)) return kind;
  return 'custom';
}

/** A short label from the file name, without the song title they usually share and without track numbers. */
export function stemLabel(name: string, songTitle: string): string {
  let base = name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_]+/g, ' ').trim();
  if (songTitle && base.toLowerCase().startsWith(songTitle.toLowerCase())) base = base.slice(songTitle.length);
  base = base.replace(/^[\s\-–.]*(\d{1,3}[\s\-–.]+)?/, '').trim();
  return base || name;
}

/** True when most of several file names look like stems (so a drop of them probably is a set of stems). */
export function looksLikeStems(names: string[]): boolean {
  if (names.length < 2) return false;
  const known = names.filter((n) => guessKind(n) !== 'custom').length;
  return known >= Math.max(2, Math.ceil(names.length * 0.6));
}

export const dbToGain = (db: number) => (db <= -60 ? 0 : 10 ** (db / 20));

export const DEFAULT_MIX_CHANNEL: Channel = { gainDb: 0, muted: false, solo: false };

/**
 * Linear gain per track. With stems, the mix channel starts muted (the stems add up to it). Solo wins: if anything
 * is soloed, only soloed tracks play.
 */
export function mixerGains(audio: { stems: Stem[]; mixChannel?: Channel; mix?: unknown }): Record<string, number> {
  const mix = audio.mixChannel ?? { ...DEFAULT_MIX_CHANNEL, muted: audio.stems.length > 0 };
  const chans = [{ id: 'mix', ...mix }, ...audio.stems.map((s) => ({ id: s.id, gainDb: s.gainDb, muted: s.muted, solo: s.solo }))];
  const anySolo = chans.some((c) => c.solo);
  const out: Record<string, number> = {};
  for (const c of chans) out[c.id] = (anySolo ? c.solo : !c.muted) ? dbToGain(c.gainDb) : 0;
  return out;
}

/** "Listen for" presets: which stems to solo. */
export const LISTEN_PRESETS: { id: string; name: string; hint: string; kinds: StemKind[] }[] = [
  { id: 'hits', name: 'Hits', hint: 'Drums alone, to mark hits', kinds: ['drums'] },
  { id: 'phrases', name: 'Vocal entries', hint: 'Vocals alone, to mark phrase entries', kinds: ['vocals'] },
  { id: 'groove', name: 'Groove', hint: 'Drums and bass, for the pulse', kinds: ['drums', 'bass'] },
  { id: 'band', name: 'No vocals', hint: 'Everything but vocals and click', kinds: ['drums', 'bass', 'keys', 'guitar', 'other', 'custom'] },
];

/** Running stereo sum of stems, one decoded stem at a time, so only one is ever fully in memory. */
export class StemSum {
  readonly l: Float32Array;
  readonly r: Float32Array;
  constructor(readonly sampleRate: number, seconds: number) {
    const n = Math.ceil(seconds * sampleRate);
    this.l = new Float32Array(n);
    this.r = new Float32Array(n);
  }
  add(chans: Float32Array[]) {
    const a = chans[0]!;
    const b = chans[1] ?? a;
    const n = Math.min(this.l.length, a.length);
    for (let i = 0; i < n; i++) {
      this.l[i]! += a[i]!;
      this.r[i]! += b[i]!;
    }
  }
  /** 16-bit WAV, scaled down if the sum would clip. */
  toWav(): Blob {
    let peak = 0;
    for (let i = 0; i < this.l.length; i++) peak = Math.max(peak, Math.abs(this.l[i]!), Math.abs(this.r[i]!));
    const k = peak > 0.98 ? 0.98 / peak : 1;
    return encodeWav([this.l, this.r], this.sampleRate, k);
  }
}

export function encodeWav(chans: Float32Array[], sampleRate: number, scale = 1): Blob {
  const n = chans[0]!.length;
  const ch = chans.length;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  data.setUint32(4, 36 + n * ch * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, ch, true);
  data.setUint32(24, sampleRate, true);
  data.setUint32(28, sampleRate * ch * 2, true);
  data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true);
  str(36, 'data');
  data.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c]![i]! * scale));
      data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  return new Blob([data.buffer], { type: 'audio/wav' });
}

/**
 * Onsets at least `threshold` × as strong as the loud ones (0 = everything, 1 = only the loudest), at least `minGap` s
 * apart. "Loud" is the 95th percentile, so one freak peak doesn't hide everything else.
 */
export function pickOnsets(a: { onsets: number[]; strengths: number[] }, threshold: number, minGap = 0.09): number[] {
  if (!a.onsets.length) return [];
  const sorted = [...a.strengths].sort((x, y) => x - y);
  const loud = sorted[Math.floor(0.95 * (sorted.length - 1))] ?? 0;
  const cut = threshold * loud;
  const out: number[] = [];
  a.onsets.forEach((t, i) => {
    if ((a.strengths[i] ?? 0) < cut) return;
    if (out.length && t - out[out.length - 1]! < minGap) return;
    out.push(t);
  });
  return out;
}

/** A song title from stem file names: what they have in common ("Song Name - Drums.wav" → "Song Name"). */
export function commonTitle(names: string[]): string {
  const bases = names.map((n) => n.replace(/\.[a-z0-9]{1,5}$/i, ''));
  let pre = bases[0] ?? '';
  for (const b of bases) while (pre && !b.startsWith(pre)) pre = pre.slice(0, -1);
  pre = pre.replace(/[\s_\-–.(\[]+$/, '').replace(/[_]+/g, ' ').trim();
  return pre.length >= 2 ? pre : 'Untitled song';
}
