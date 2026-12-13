// Project documents live in IndexedDB (via Dexie); audio and peaks live in OPFS (assets.ts).
import Dexie, { type Table } from 'dexie';
import type { Project } from '../model/types';
import { audioPath, peaksPath, removeFile } from './assets';

export type ProjectRow = {
  id: string;
  title: string;
  artist?: string;
  updatedAt: string;
  durationSec: number;
  audioSha?: string;
  audioBytes: number;
  sectionCount: number;
  markerCount: number;
  lastBackupAt?: string;
  doc: Project;
};

class CueSketchDB extends Dexie {
  projects!: Table<ProjectRow, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  constructor() {
    super('cuesketch');
    this.version(1).stores({ projects: 'id, updatedAt', meta: 'key' });
  }
}

export const db = new CueSketchDB();

export async function saveProject(p: Project): Promise<void> {
  const mix = p.audio.mix;
  await db.transaction('rw', db.projects, async () => {
    const prev = await db.projects.get(p.id);
    await db.projects.put({
      id: p.id,
      title: p.title,
      artist: p.artist,
      updatedAt: p.updatedAt,
      durationSec: mix?.durationSec ?? 0,
      audioSha: mix?.sha256,
      audioBytes: mix?.bytes ?? 0,
      sectionCount: p.sections.length,
      markerCount: p.markers.length,
      lastBackupAt: prev?.lastBackupAt,
      doc: p,
    });
  });
}

export const getProject = (id: string) => db.projects.get(id);

export const listProjects = () => db.projects.orderBy('updatedAt').reverse().toArray();

export async function markBackedUp(id: string, at = new Date().toISOString()) {
  await db.projects.update(id, { lastBackupAt: at });
}

/** Delete a project, and its audio/peaks if no other project uses them. */
export async function deleteProject(id: string): Promise<void> {
  const row = await db.projects.get(id);
  await db.projects.delete(id);
  const mix = row?.doc.audio.mix;
  if (!mix) return;
  const still = await db.projects.filter((r) => r.audioSha === mix.sha256).count();
  if (still === 0) {
    await removeFile(audioPath(mix));
    await removeFile(peaksPath(mix.sha256));
  }
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}
