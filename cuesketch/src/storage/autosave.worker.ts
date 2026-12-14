// Writes a project's bundle to its linked file off the main thread, so autosave never stalls playback or drawing.
// Packing reads the audio from OPFS and zips it (stored, not compressed), then streams it into the file.
import type { ProjectDoc } from '../model/types';
import { bundleBytes } from './bundle';

type Msg = { id: number; handle: FileSystemFileHandle; doc: ProjectDoc };

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, handle, doc } = e.data;
  try {
    const bytes = await bundleBytes(doc);
    const out = await handle.createWritable();
    await out.write(bytes as BufferSource);
    await out.close();
    self.postMessage({ id, ok: true });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
