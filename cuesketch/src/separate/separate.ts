// In-browser stem separation: the model download (opt-in, cached in OPFS) and running a separation in a worker.
// The audio never leaves the device; the only network request is the one-time model download.
import { readFile, removeFile, sha256, writeFile } from '../storage/assets';
import type { SeparateMessage, SeparateRequest } from './separate.worker';

export const MODEL = {
  name: 'Demucs v4 (htdemucs)',
  url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx',
  bytes: 180_534_758,
  sha256: 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077',
  path: ['models', 'htdemucs_embedded.onnx'],
  sampleRate: 44100,
  /** Seconds of audio per model run, and how far apart runs start. */
  segment: 343980 / 44100,
  stride: Math.floor(343980 * 0.75) / 44100,
};

export async function modelReady(): Promise<boolean> {
  const f = await readFile(MODEL.path);
  return !!f && f.size === MODEL.bytes;
}

export async function deleteModel(): Promise<void> {
  await removeFile(MODEL.path);
}

/** Download the model once, check it, and keep it in OPFS. */
export async function downloadModel(onProgress: (loaded: number, total: number) => void, signal: AbortSignal): Promise<void> {
  const res = await fetch(MODEL.url, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok || !res.body) throw new Error(`The model download failed (${res.status}). Try again later.`);
  const total = Number(res.headers.get('Content-Length')) || MODEL.bytes;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded, total);
  }
  const blob = new Blob(chunks as BlobPart[]);
  chunks.length = 0;
  if (blob.size !== MODEL.bytes || (await sha256(await blob.arrayBuffer())) !== MODEL.sha256)
    throw new Error('The downloaded model was not the expected file, so it was not kept.');
  await writeFile(MODEL.path, blob, true);
}

export type DeviceCheck = { gpu: boolean; threads: number; warnings: string[] };

export function checkDevice(durationSec: number): DeviceCheck {
  const warnings: string[] = [];
  const nav = navigator as Navigator & { gpu?: unknown; deviceMemory?: number };
  const gpu = !!nav.gpu;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const threads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  // Peak memory: the model (~0.7 GB in use), the song at 44.1 kHz in floats, and four 16-bit stems.
  const songMb = (durationSec * MODEL.sampleRate * 2 * (4 + 4 * 2)) / 1e6;
  if (ios) warnings.push('iPhone and iPad browsers often stop a separation part way for lack of memory. A computer works best.');
  else if (nav.deviceMemory && nav.deviceMemory < 4) warnings.push(`This device reports ${nav.deviceMemory} GB of memory; separation needs about ${Math.round(700 + songMb)} MB and may fail.`);
  if (durationSec > 600) warnings.push('This song is over 10 minutes; separation will take a long time and a lot of memory.');
  if (!gpu) warnings.push('No WebGPU here, so it runs on the processor: expect a few times the song’s length, or more.');
  return { gpu, threads, warnings };
}

export type SeparationJob = {
  promise: Promise<{ name: string; wav: Blob }[]>;
  cancel(): void;
};

/** Resample to 44.1 kHz stereo (the model's rate) and separate in a worker. */
export function separate(
  buffer: AudioBuffer,
  device: DeviceCheck,
  onProgress: (p: { stage: 'preparing' | 'loading' | 'separating'; done?: number; total?: number; msPerSegment?: number; backend?: string }) => void,
): SeparationJob {
  let worker: Worker | null = null;
  let cancelled = false;
  let reject: (e: Error) => void = () => {};
  const promise = new Promise<{ name: string; wav: Blob }[]>((resolve, rej) => {
    reject = rej;
    void (async () => {
      try {
        onProgress({ stage: 'preparing' });
        const ctx = new OfflineAudioContext(2, Math.ceil(buffer.duration * MODEL.sampleRate), MODEL.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start();
        const r = await ctx.startRendering();
        const left = r.getChannelData(0).slice();
        const right = (r.numberOfChannels > 1 ? r.getChannelData(1) : r.getChannelData(0)).slice();
        const file = await readFile(MODEL.path);
        if (!file) throw new Error('The model is not downloaded.');
        const model = await file.arrayBuffer();
        if (cancelled) return;
        onProgress({ stage: 'loading' });
        worker = new Worker(new URL('./separate.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<SeparateMessage>) => {
          const m = e.data;
          if (m.type === 'ready') onProgress({ stage: 'separating', done: 0, backend: m.backend });
          else if (m.type === 'progress') onProgress({ stage: 'separating', done: m.done, total: m.total, msPerSegment: m.msPerSegment });
          else {
            worker?.terminate();
            if (m.type === 'done') resolve(m.stems);
            else rej(new Error(m.message));
          }
        };
        worker.onerror = (e) => {
          worker?.terminate();
          rej(new Error(e.message || 'Separation stopped unexpectedly (possibly out of memory).'));
        };
        worker.postMessage({ model, left, right, gpu: device.gpu, threads: device.threads } satisfies SeparateRequest, [model, left.buffer, right.buffer]);
      } catch (e) {
        rej(e instanceof Error ? e : new Error(String(e)));
      }
    })();
  });
  return {
    promise,
    cancel() {
      cancelled = true;
      worker?.terminate();
      reject(new Error('cancelled'));
    },
  };
}
