import { describe, expect, it } from 'vitest';
import { newProject } from '../model/project';
import { splitAt } from '../model/ops';
import { packBundle, slug, unpackBundle } from './bundle';

describe('bundle', () => {
  it('round-trips the project and files', () => {
    const p = splitAt(
      newProject({ sha256: 'abc', name: 'Way Maker.wav', mime: 'audio/wav', durationSec: 100, sampleRate: 48000, bytes: 4 }),
      30,
      100,
    ).project;
    const audio = new Uint8Array([1, 2, 3, 4]);
    const zip = packBundle(p, { 'audio/abc.wav': audio });
    const back = unpackBundle(zip);
    expect(back.project).toEqual(p);
    expect(Array.from(back.files['audio/abc.wav']!)).toEqual([1, 2, 3, 4]);
  });
  it('explains bad input', () => {
    expect(() => unpackBundle(new Uint8Array([1, 2, 3]))).toThrow(/not a readable/);
  });
  it('makes safe file names', () => {
    expect(slug('Way Maker (Live) / v2')).toBe('Way-Maker-Live-v2');
    expect(slug('???')).toBe('project');
  });
});
