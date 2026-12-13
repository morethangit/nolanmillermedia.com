// Content-addressed asset store in the Origin Private File System:
//   audio/<sha256>.<ext>   the imported file, byte for byte
//   peaks/<sha256>.bin     waveform peaks (see audio/peaks.ts)

export type AssetRef = {
  sha256: string;
  name: string;
  mime: string;
  durationSec: number;
  sampleRate: number;
  bytes: number;
};

export async function sha256(data: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function extOf(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1]!.toLowerCase() : 'bin';
}

export const opfsAvailable = () => typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory;

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();

function writer(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./opfs-writer.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; error?: string }>) => {
      const p = pending.get(e.data.id);
      pending.delete(e.data.id);
      if (e.data.ok) p?.resolve();
      else p?.reject(new Error(e.data.error));
    };
  }
  return worker;
}

/**
 * Writes `data` to OPFS. A Blob/File is passed by reference (no copy in this thread);
 * an ArrayBuffer is copied, so the caller's buffer stays usable.
 */
export function writeFile(path: string[], data: ArrayBuffer | Blob, overwrite = false): Promise<void> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    if (data instanceof Blob) writer().postMessage({ id, path, data, overwrite });
    else {
      const copy = data.slice(0);
      writer().postMessage({ id, path, data: copy, overwrite }, [copy]);
    }
  });
}

export async function readFile(path: string[]): Promise<File | null> {
  try {
    let dir = await navigator.storage.getDirectory();
    for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    return await (await dir.getFileHandle(path[path.length - 1]!)).getFile();
  } catch {
    return null;
  }
}

export const audioPath = (a: Pick<AssetRef, 'sha256' | 'name'>) => ['audio', `${a.sha256}.${extOf(a.name)}`];
export const peaksPath = (sha: string) => ['peaks', `${sha}.bin`];

export async function removeFile(path: string[]): Promise<void> {
  try {
    let dir = await navigator.storage.getDirectory();
    for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
    await dir.removeEntry(path[path.length - 1]!);
  } catch {
    /* already gone */
  }
}
