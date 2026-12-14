import { describe, expect, it } from 'vitest';
import { commonTitle, dbToGain, guessKind, looksLikeStems, mixerGains, pickOnsets, stemLabel, StemSum } from './stems';
import type { Stem } from '../model/types';

const stem = (id: string, p: Partial<Stem> = {}): Stem => ({
  id,
  kind: 'drums',
  label: id,
  asset: { sha256: id, name: `${id}.wav`, mime: 'audio/wav', durationSec: 1, sampleRate: 44100, bytes: 1 },
  gainDb: 0,
  muted: false,
  solo: false,
  color: '#fff',
  source: 'upload',
  ...p,
});

describe('stems', () => {
  it('guesses kinds from file names', () => {
    expect(guessKind('Song - Drums.wav')).toBe('drums');
    expect(guessKind('03_BGV.mp3')).toBe('vocals');
    expect(guessKind('Click Track.wav')).toBe('click');
    expect(guessKind('Bass.aif')).toBe('bass');
    expect(guessKind('Keys 2.wav')).toBe('keys');
    expect(guessKind('Electric Gtr.wav')).toBe('guitar');
    expect(guessKind('htdemucs other.wav')).toBe('other');
    expect(guessKind('Mystery.wav')).toBe('custom');
  });

  it('labels and titles from shared names', () => {
    expect(stemLabel('Great Song - 01 Drums.wav', 'Great Song')).toBe('Drums');
    expect(commonTitle(['Great Song - Drums.wav', 'Great Song - Bass.wav', 'Great Song - Vox.wav'])).toBe('Great Song');
    expect(commonTitle(['a.wav', 'b.wav'])).toBe('Untitled song');
    expect(looksLikeStems(['x Drums.wav', 'x Bass.wav', 'x Vocals.wav'])).toBe(true);
    expect(looksLikeStems(['Song one.mp3', 'Song two.mp3'])).toBe(false);
  });

  it('mixes: mix muted by default with stems, solo wins, mute and dB', () => {
    expect(mixerGains({ stems: [] }).mix).toBe(1);
    const g = mixerGains({ stems: [stem('a'), stem('b', { muted: true }), stem('c', { gainDb: -6 })] });
    expect(g.mix).toBe(0);
    expect(g.a).toBe(1);
    expect(g.b).toBe(0);
    expect(g.c).toBeCloseTo(0.501, 2);
    const s = mixerGains({ stems: [stem('a', { solo: true }), stem('b')], mixChannel: { gainDb: 0, muted: false, solo: false } });
    expect(s).toEqual({ mix: 0, a: 1, b: 0 });
    expect(dbToGain(-60)).toBe(0);
  });

  it('sums stems into a WAV that does not clip', async () => {
    const sum = new StemSum(8000, 0.01);
    const a = new Float32Array(80).fill(0.8);
    sum.add([a]);
    sum.add([a, a]);
    const wav = sum.toWav();
    expect(wav.size).toBe(44 + 80 * 2 * 2);
    const v = new DataView(await wav.arrayBuffer());
    expect(Math.abs(v.getInt16(44, true))).toBeLessThanOrEqual(32767);
    expect(v.getInt16(44, true)).toBeGreaterThan(31000);
  });

  it('picks onsets by strength and spacing', () => {
    const a = { onsets: [1, 1.05, 2, 3, 4], strengths: [1, 0.9, 0.2, 0.8, 0.5] };
    expect(pickOnsets(a, 0)).toEqual([1, 2, 3, 4]);
    // 95th percentile of strengths is 0.9 (index 3 of 5 sorted).
    expect(pickOnsets(a, 0.6)).toEqual([1, 3]);
    expect(pickOnsets(a, 1)).toEqual([1]);
  });
});
