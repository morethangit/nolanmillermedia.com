// Project documents live in IndexedDB (via Dexie); audio and peaks live in OPFS (assets.ts).
import Dexie, { type Table } from 'dexie';
import { migrate, projectAssets } from '../model/project';
import type { ProjectDoc } from '../model/types';
import { audioPath, peaksPath, removeFile } from './assets';

export type ProjectRow = {
  id: string;
  title: string;
  updatedAt: string;
  songCount: number;
  songTitles: string[];
  durationSec: number;
  audioShas: string[];
  audioBytes: number;
  sectionCount: number;
  markerCount: number;
  lastBackupAt?: string;
  /** May be an older schema in rows saved before an update: read it through `docOf`. */
  doc: ProjectDoc;
};

/** The row's project, migrated to the current schema. */
export function docOf(row: ProjectRow): ProjectDoc {
  return migrate(row.doc);
}

function rowFields(p: ProjectDoc): Omit<ProjectRow, 'lastBackupAt'> {
  const assets = projectAssets(p);
  return {
    id: p.id,
    title: p.title,
    updatedAt: p.updatedAt,
    songCount: p.songs.length,
    songTitles: p.songs.map((s) => s.title),
    durationSec: p.songs.reduce((a, s) => a + (s.audio.mix?.durationSec ?? 0), 0),
    audioShas: [...new Set(assets.map((a) => a.sha256))],
    audioBytes: assets.reduce((a, x) => a + x.bytes, 0),
    sectionCount: p.songs.reduce((a, s) => a + s.sections.length, 0),
    markerCount: p.songs.reduce((a, s) => a + s.markers.length, 0),
    doc: p,
  };
}

class CueSketchDB extends Dexie {
  projects!: Table<ProjectRow, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  constructor() {
    super('cuesketch');
    this.version(1).stores({ projects: 'id, updatedAt', meta: 'key' });
  }
}

export const db = new CueSketchDB();

export async function saveProject(p: ProjectDoc): Promise<void> {
  await db.transaction('rw', db.projects, async () => {
    const prev = await db.projects.get(p.id);
    await db.projects.put({ ...rowFields(p), lastBackupAt: prev?.lastBackupAt });
  });
}

/** Rows saved by older versions lack the multi-song fields: fill them in from the migrated doc. */
function upgradeRow(r: ProjectRow | undefined): ProjectRow | undefined {
  if (!r || (r.songTitles && r.doc.schema === 2)) return r;
  try {
    return { ...rowFields(migrate(r.doc)), lastBackupAt: r.lastBackupAt };
  } catch {
    return r;
  }
}

export const getProject = async (id: string) => upgradeRow(await db.projects.get(id));

export const listProjects = async () => (await db.projects.orderBy('updatedAt').reverse().toArray()).map((r) => upgradeRow(r)!);

export async function markBackedUp(id: string, at = new Date().toISOString()) {
  await db.projects.update(id, { lastBackupAt: at });
}

/** Delete a project, and its audio/peaks if no other project uses them. */
export async function deleteProject(id: string): Promise<void> {
  const row = await getProject(id);
  await db.projects.delete(id);
  if (row) await collectAudio(projectAssets(docOf(row)));
}

/** Remove audio files (and peaks) that no saved project uses any more. */
export async function collectAudio(candidates: { sha256: string; name: string }[]): Promise<void> {
  if (!candidates.length) return;
  const used = new Set<string>();
  for (const r of await listProjects()) for (const sha of r.audioShas ?? []) used.add(sha);
  for (const a of candidates) {
    if (used.has(a.sha256)) continue;
    used.add(a.sha256); // once
    await removeFile(audioPath(a));
    await removeFile(peaksPath(a.sha256));
  }
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}
