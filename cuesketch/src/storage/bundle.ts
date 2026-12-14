// .cuesketch bundles: a zip of project.json + audio/<sha256>.<ext> + peaks/<sha256>.bin.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { migrate, projectAssets } from '../model/project';
import type { ProjectDoc } from '../model/types';
import { audioPath, peaksPath, readFile, writeFile } from './assets';

export const BUNDLE_EXT = '.cuesketch';

/** Pure: build the zip bytes. Audio is stored, not deflated (already compressed, or WAV that barely shrinks). */
export function packBundle(project: ProjectDoc, files: Record<string, Uint8Array>): Uint8Array {
  const z: Zippable = { 'project.json': [strToU8(JSON.stringify(project, null, 2)), { level: 6 }] };
  for (const [path, data] of Object.entries(files)) z[path] = [data, { level: 0 }];
  return zipSync(z, { mtime: new Date(project.updatedAt) });
}

/** Pure: read the zip bytes. Throws a user-facing message on anything unexpected. */
export function unpackBundle(bytes: Uint8Array): { project: ProjectDoc; files: Record<string, Uint8Array> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('This file is not a readable CueSketch backup.');
  }
  const json = entries['project.json'];
  if (!json) throw new Error('This backup has no project.json inside.');
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(json));
  } catch {
    throw new Error('The project.json inside this backup is damaged.');
  }
  const project = migrate(raw);
  const files: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(entries)) if (k !== 'project.json' && !k.endsWith('/')) files[k] = v;
  return { project, files };
}

export function slug(s: string): string {
  return s.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'project';
}

/** Bundle bytes for a project: its JSON plus every song's audio and peaks. */
export async function bundleBytes(p: ProjectDoc): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const mixes = new Set(p.songs.map((s) => s.audio.mix?.sha256));
  for (const asset of projectAssets(p)) {
    if (files[audioPath(asset).join('/')]) continue;
    const a = await readFile(audioPath(asset));
    if (!a && !mixes.has(asset.sha256)) continue; // a missing stem: back up the rest
    if (!a) throw new Error(`The audio “${asset.name}” is missing from this device, so it can't go in the backup. Export the plan only, or re-link the audio first.`);
    files[audioPath(asset).join('/')] = new Uint8Array(await a.arrayBuffer());
    const pk = await readFile(peaksPath(asset.sha256));
    if (pk) files[peaksPath(asset.sha256).join('/')] = new Uint8Array(await pk.arrayBuffer());
  }
  return packBundle(p, files);
}

export function bundleName(p: ProjectDoc): string {
  return `${slug(p.title)}${BUNDLE_EXT}`;
}

export async function exportBundle(p: ProjectDoc): Promise<File> {
  return new File([(await bundleBytes(p)) as BlobPart], bundleName(p), { type: 'application/zip' });
}

export function exportPlan(p: ProjectDoc): File {
  return new File([JSON.stringify(p, null, 2)], `${slug(p.title)}.json`, { type: 'application/json' });
}

/** Read a .cuesketch bundle or a project.json; writes bundled audio into OPFS. `missing` counts songs without audio. */
export async function importProjectFile(file: File): Promise<{ project: ProjectDoc; missing: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
  if (!isZip) {
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error(`“${file.name}” isn't a CueSketch backup (.cuesketch) or project file (.json).`);
    }
    const project = migrate(raw);
    return { project, missing: project.songs.filter((s) => s.audio.mix).length };
  }
  const { project, files } = unpackBundle(bytes);
  for (const [path, data] of Object.entries(files)) {
    const parts = path.split('/');
    if ((parts[0] === 'audio' || parts[0] === 'peaks') && parts.length === 2)
      await writeFile(parts, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  }
  return { project, missing: project.songs.filter((s) => s.audio.mix && !files[audioPath(s.audio.mix).join('/')]).length };
}
