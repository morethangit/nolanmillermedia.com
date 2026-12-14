// Saving to real files on disk, so a project is one file that Save keeps up to date (not a new copy each time).
// Uses the File System Access API: desktop Chrome and Edge. Safari and iOS don't have it; there, Save hands the
// file to the share sheet or a download under the same name every time.
import { strFromU8, unzipSync } from 'fflate';
import type { ProjectDoc } from '../model/types';
import { BUNDLE_EXT, bundleBytes, bundleName } from './bundle';
import { getMeta, setMeta } from './db';

type Perm = 'granted' | 'denied' | 'prompt';
type Handle = FileSystemHandle & {
  queryPermission?(o: { mode: 'read' | 'readwrite' }): Promise<Perm>;
  requestPermission?(o: { mode: 'read' | 'readwrite' }): Promise<Perm>;
};
type FileHandle = FileSystemFileHandle & Handle;
type DirHandle = FileSystemDirectoryHandle & Handle;

type Pickers = {
  showSaveFilePicker(o: object): Promise<FileHandle>;
  showOpenFilePicker(o: object): Promise<FileHandle[]>;
  showDirectoryPicker(o: object): Promise<DirHandle>;
};
const w = globalThis as unknown as Partial<Pickers>;

/** True where Save can write to a file you chose and keep writing to it. */
export const canLinkFiles = () => typeof w.showSaveFilePicker === 'function' && typeof w.showOpenFilePicker === 'function';
export const canPickFolder = () => typeof w.showDirectoryPicker === 'function';

export type FileLink = { handle: FileHandle; name: string; savedAt: string; folder?: string };
export type RecentFile = { handle: FileHandle; name: string; projectId: string; title: string; at: string };

const TYPES = [{ description: 'CueSketch project', accept: { 'application/zip': [BUNDLE_EXT] } }];
const LINKS = 'fileLinks';
const RECENT = 'recentFiles';
const FOLDER = 'saveFolder';
const MAX_RECENT = 12;

async function allowed(h: Handle, mode: 'read' | 'readwrite'): Promise<boolean> {
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode })) === 'granted') return true;
  return (await h.requestPermission?.({ mode })) === 'granted';
}

export async function getLink(projectId: string): Promise<FileLink | undefined> {
  return (await getMeta<Record<string, FileLink>>(LINKS))?.[projectId];
}

async function setLink(projectId: string, link: FileLink | null) {
  const all = { ...((await getMeta<Record<string, FileLink>>(LINKS)) ?? {}) };
  if (link) all[projectId] = link;
  else delete all[projectId];
  await setMeta(LINKS, all);
}

export async function unlink(projectId: string) {
  await setLink(projectId, null);
}

export async function recentFiles(): Promise<RecentFile[]> {
  return (await getMeta<RecentFile[]>(RECENT)) ?? [];
}

async function remember(r: Omit<RecentFile, 'at'>) {
  const list = (await recentFiles()).filter((x) => x.projectId !== r.projectId && x.name !== r.name);
  await setMeta(RECENT, [{ ...r, at: new Date().toISOString() }, ...list].slice(0, MAX_RECENT));
}

export async function forgetRecent(i: number) {
  const list = await recentFiles();
  list.splice(i, 1);
  await setMeta(RECENT, list);
}

export async function savedFolderName(): Promise<string | undefined> {
  return (await getMeta<DirHandle>(FOLDER))?.name;
}

async function write(h: FileHandle, bytes: Uint8Array) {
  const out = await h.createWritable();
  await out.write(bytes as BufferSource);
  await out.close();
}

async function finish(doc: ProjectDoc, handle: FileHandle, folder?: string): Promise<FileLink> {
  const link: FileLink = { handle, name: handle.name, savedAt: new Date().toISOString(), ...(folder ? { folder } : {}) };
  await setLink(doc.id, link);
  await remember({ handle, name: handle.name, projectId: doc.id, title: doc.title });
  return link;
}

/** Save to the project's file; returns null if it has none yet (or it can't be written), so the caller can ask where. */
export async function saveLinked(doc: ProjectDoc): Promise<FileLink | null> {
  const link = await getLink(doc.id);
  if (!link) return null;
  if (!(await allowed(link.handle, 'readwrite'))) return null;
  await write(link.handle, await bundleBytes(doc));
  return finish(doc, link.handle, link.folder);
}

let autoWorker: Worker | null = null;
let autoSeq = 0;

/** Pack and write in a worker; falls back to this thread where workers can't write files. */
async function writeInWorker(h: FileHandle, doc: ProjectDoc): Promise<void> {
  if (typeof Worker === 'undefined') return write(h, await bundleBytes(doc));
  autoWorker ??= new Worker(new URL('./autosave.worker.ts', import.meta.url), { type: 'module' });
  const w = autoWorker;
  const id = ++autoSeq;
  await new Promise<void>((resolve, reject) => {
    const on = (e: MessageEvent<{ id: number; ok: boolean; error?: string }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', on);
      if (e.data.ok) resolve();
      else reject(new Error(e.data.error ?? 'Write failed'));
    };
    w.addEventListener('message', on);
    w.postMessage({ id, handle: h, doc });
  });
}

/**
 * Autosave to the project's file, but only if it has one and the browser already lets us write it: never asks for
 * permission (that needs a click). Null when there's nothing to do.
 */
export async function autosaveLinked(doc: ProjectDoc): Promise<FileLink | null> {
  const link = await getLink(doc.id);
  if (!link) return null;
  if (link.handle.queryPermission && (await link.handle.queryPermission({ mode: 'readwrite' })) !== 'granted') return null;
  await writeInWorker(link.handle, doc);
  const next: FileLink = { ...link, savedAt: new Date().toISOString() };
  await setLink(doc.id, next);
  return next;
}

/** Ask where, write, and make that the project's file. Null if the user cancelled. */
export async function saveAs(doc: ProjectDoc): Promise<FileLink | null> {
  let h: FileHandle;
  try {
    h = await w.showSaveFilePicker!({ suggestedName: bundleName(doc), types: TYPES, id: 'cuesketch' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
  await write(h, await bundleBytes(doc));
  return finish(doc, h);
}

/** The id of the project inside a bundle file, without unpacking its audio. */
async function projectIdIn(f: File): Promise<string | null> {
  try {
    const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (x) => x.name === 'project.json' });
    const raw = entries['project.json'];
    return raw ? ((JSON.parse(strFromU8(raw)) as { id?: string }).id ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * Save into a folder (the one used last, or ask for one), as "<title>.cuesketch". If a different project already has
 * that name there, it becomes "<title> 2.cuesketch" rather than overwriting it.
 */
export async function saveToFolder(doc: ProjectDoc, choose: boolean): Promise<FileLink | null> {
  let dir = choose ? undefined : await getMeta<DirHandle>(FOLDER);
  if (dir && !(await allowed(dir, 'readwrite'))) dir = undefined;
  if (!dir) {
    try {
      dir = await w.showDirectoryPicker!({ mode: 'readwrite', id: 'cuesketch-folder' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null;
      throw e;
    }
    await setMeta(FOLDER, dir);
  }
  const base = bundleName(doc).slice(0, -BUNDLE_EXT.length);
  let handle: FileHandle | undefined;
  for (let n = 1; n < 100 && !handle; n++) {
    const name = `${base}${n > 1 ? ` ${n}` : ''}${BUNDLE_EXT}`;
    let existing: FileHandle | undefined;
    try {
      existing = (await dir.getFileHandle(name)) as FileHandle;
    } catch {
      existing = undefined;
    }
    if (!existing) handle = (await dir.getFileHandle(name, { create: true })) as FileHandle;
    else if ((await projectIdIn(await existing.getFile())) === doc.id) handle = existing;
  }
  if (!handle) throw new Error('Too many files with that name in the folder.');
  await write(handle, await bundleBytes(doc));
  return finish(doc, handle, dir.name);
}

/** Pick a .cuesketch file to open. Null if cancelled. */
export async function pickProjectFile(): Promise<{ file: File; handle: FileHandle } | null> {
  try {
    const [h] = await w.showOpenFilePicker!({ types: TYPES, id: 'cuesketch', excludeAcceptAllOption: false });
    if (!h) return null;
    return { file: await h.getFile(), handle: h };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
}

/** Read a recent file again (asks for permission if the browser forgot it). */
export async function readRecent(r: RecentFile): Promise<File> {
  if (!(await allowed(r.handle, 'read'))) throw new Error(`No permission to read “${r.name}”.`);
  try {
    return await r.handle.getFile();
  } catch {
    throw new Error(`“${r.name}” isn't where it was (moved, renamed or deleted).`);
  }
}

/** After opening a file, Save goes back to it. */
export async function linkOpened(doc: ProjectDoc, handle: FileHandle) {
  await finish(doc, handle);
}
