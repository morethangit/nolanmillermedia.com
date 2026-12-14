import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '../../test-results/fixtures');

/**
 * A stereo 16-bit WAV: a 220 Hz tone whose loudness steps every 15 s (so the waveform has
 * visible sections) with a click every half second. Cached between runs.
 */
export function wav(seconds: number, sampleRate = 44100): string {
  const file = join(DIR, `tone-${seconds}s-${sampleRate}.wav`);
  if (existsSync(file)) return file;
  mkdirSync(DIR, { recursive: true });
  const frames = Math.round(seconds * sampleRate);
  const buf = Buffer.alloc(44 + frames * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + frames * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(frames * 4, 40);
  const levels = [0.15, 0.35, 0.6, 0.85, 0.4, 0.25, 0.7, 0.5];
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    const lvl = levels[Math.floor(t / 15) % levels.length]!;
    let v = lvl * Math.sin(2 * Math.PI * 220 * t);
    if (t % 0.5 < 0.004) v = 0.95;
    const s = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    buf.writeInt16LE(s, 44 + i * 4);
    buf.writeInt16LE(s, 46 + i * 4);
  }
  // Write then rename, so a parallel worker never reads a half-written file.
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, buf);
  renameSync(tmp, file);
  return file;
}

export function junk(): string {
  mkdirSync(DIR, { recursive: true });
  const file = join(DIR, 'not-audio.mp3');
  writeFileSync(file, 'this is not audio');
  return file;
}

/** One stem file: `kind` decides the sound (drums click every 0.5 s, bass hums, vocals sing in phrases). */
export function stem(name: string, kind: 'drums' | 'bass' | 'vocals', seconds: number, sampleRate = 44100): string {
  const file = join(DIR, `${name}`);
  if (existsSync(file)) return file;
  mkdirSync(DIR, { recursive: true });
  const frames = Math.round(seconds * sampleRate);
  const buf = Buffer.alloc(44 + frames * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + frames * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(frames * 4, 40);
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    let v = 0;
    if (kind === 'drums') {
      const p = t % 0.5;
      v = p < 0.06 ? 0.9 * Math.exp(-p * 60) * noise() : 0;
    } else if (kind === 'bass') v = 0.4 * Math.sin(2 * Math.PI * 55 * t);
    else v = t % 4 < 2.5 ? 0.3 * Math.sin(2 * Math.PI * 330 * t) * Math.min(1, (t % 4) * 20) : 0;
    const s = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    buf.writeInt16LE(s, 44 + i * 4);
    buf.writeInt16LE(s, 46 + i * 4);
  }
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, buf);
  renameSync(tmp, file);
  return file;
}
