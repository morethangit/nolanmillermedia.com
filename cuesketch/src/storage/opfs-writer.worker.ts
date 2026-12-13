// Writes files into OPFS with a sync access handle. Safari only supports writing OPFS files
// this way (inside a worker), so all writes go through here on every browser.
/// <reference lib="webworker" />

type Req = { id: number; path: string[]; data: ArrayBuffer | Blob; overwrite: boolean };
type Movable = FileSystemFileHandle & { move?: (name: string) => Promise<void> };

async function writeTo(handle: FileSystemFileHandle, data: ArrayBuffer) {
  const h = await handle.createSyncAccessHandle();
  try {
    h.truncate(0);
    h.write(new Uint8Array(data), { at: 0 });
    h.flush();
  } finally {
    h.close();
  }
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, path, overwrite } = e.data;
  try {
    const data = e.data.data instanceof Blob ? await e.data.data.arrayBuffer() : e.data.data;
    let dir = await navigator.storage.getDirectory();
    for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
    const name = path[path.length - 1]!;
    const existing = await dir.getFileHandle(name).catch(() => null);
    if (existing && !overwrite && (await existing.getFile()).size === data.byteLength) {
      self.postMessage({ id, ok: true }); // content-addressed: same name, same bytes
      return;
    }
    // Write-then-rename where supported, so a killed app never leaves a half-written file under its real name.
    const tmp = (await dir.getFileHandle(name + '.part', { create: true })) as Movable;
    await writeTo(tmp, data);
    let moved = false;
    if (typeof tmp.move === 'function') {
      if (existing) await dir.removeEntry(name);
      moved = await tmp.move(name).then(() => true, () => false);
    }
    if (!moved) {
      await writeTo(await dir.getFileHandle(name, { create: true }), data);
      await dir.removeEntry(name + '.part').catch(() => {});
    }
    self.postMessage({ id, ok: true });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) });
  }
};
