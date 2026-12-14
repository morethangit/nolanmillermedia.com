// Stem separation (Demucs v4 "htdemucs") with ONNX Runtime, one 7.8 s segment at a time.
// The output is final once the next segment no longer overlaps it, so only one segment of overlap-add is kept in
// floats; everything else goes straight into 16-bit WAV data.
import { CONSTANTS, prepareModelInput, standaloneIspec, standaloneMask } from 'demucs-web';
import type * as Ort from 'onnxruntime-web';

export type SeparateRequest = { model: ArrayBuffer; left: Float32Array; right: Float32Array; gpu: boolean; threads: number };
export type SeparateMessage =
  | { type: 'ready'; backend: 'webgpu' | 'wasm' }
  | { type: 'progress'; done: number; total: number; msPerSegment: number }
  | { type: 'done'; stems: { name: string; wav: Blob }[] }
  | { type: 'error'; message: string };

const { SAMPLE_RATE, TRAINING_SAMPLES: L, MODEL_SPEC_BINS, MODEL_SPEC_FRAMES, SEGMENT_OVERLAP, TRACKS } = CONSTANTS;
const post = (m: SeparateMessage) => (self as unknown as Worker).postMessage(m);

/**
 * Where to load ONNX Runtime from: the free jsDelivr CDN (pinned to the exact version, so the files never change), or
 * this site's own copy if the CDN can't be reached. Either way the service worker keeps it after the first time.
 */
async function ortBase(): Promise<string> {
  const local = `${self.location.origin}/ort/`;
  try {
    const r = await fetch(`${__ORT_CDN__}ort-wasm-simd-threaded.asyncify.mjs`, { mode: 'cors', signal: AbortSignal.timeout(8000) });
    return r.ok ? __ORT_CDN__ : local;
  } catch {
    return local;
  }
}

self.onmessage = async (e: MessageEvent<SeparateRequest>) => {
  try {
    const { model, left, right, gpu, threads } = e.data;
    const base = await ortBase();
    const ort = (await import(/* @vite-ignore */ `${base}ort.webgpu.min.mjs`)) as typeof Ort;
    ort.env.wasm.numThreads = threads;
    ort.env.wasm.wasmPaths = base;
    let session: Ort.InferenceSession;
    let backend: 'webgpu' | 'wasm' = 'wasm';
    // WebGPU when there is a usable adapter, else the processor. Asking for a GPU that isn't there makes ONNX Runtime's
    // first initialisation fail for good, so check for an adapter first.
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
    const adapter = gpu && nav.gpu ? await nav.gpu.requestAdapter().catch(() => null) : null;
    try {
      if (!adapter) throw new Error('no WebGPU adapter');
      session = await ort.InferenceSession.create(model, { executionProviders: ['webgpu'], graphOptimizationLevel: 'basic' });
      backend = 'webgpu';
    } catch (e) {
      if (adapter) console.warn('WebGPU separation unavailable, using the processor:', e);
      session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'basic' });
    }
    post({ type: 'ready', backend });

    const total = left.length;
    const stride = Math.floor(L * (1 - SEGMENT_OVERLAP));
    const segments = Math.max(1, Math.ceil(Math.max(0, total - L) / stride) + 1);
    const nT = TRACKS.length;
    // Overlap-add accumulators for the current segment window [start, start + L).
    const acc = Array.from({ length: nT }, () => [new Float32Array(L), new Float32Array(L)] as const);
    const wsum = new Float32Array(L);
    const out = Array.from({ length: nT }, () => new Int16Array(total * 2));
    const segL = new Float32Array(L);
    const segR = new Float32Array(L);
    let done = 0;
    const t0 = performance.now();

    for (let start = 0; start < total; start += stride) {
      const len = Math.min(L, total - start);
      segL.fill(0);
      segR.fill(0);
      segL.set(left.subarray(start, start + len));
      segR.set(right.subarray(start, start + len));
      const input = prepareModelInput(segL, segR);
      const feeds: Record<string, Ort.Tensor> = { [session.inputNames[0]!]: new ort.Tensor('float32', input.waveform, [1, 2, L]) };
      if (session.inputNames.length > 1) feeds[session.inputNames[1]!] = new ort.Tensor('float32', input.magSpec, [1, 4, MODEL_SPEC_BINS, MODEL_SPEC_FRAMES]);
      const res = await session.run(feeds);
      let time: Float32Array | null = null;
      let dims: readonly number[] = [];
      let freq: Float32Array | null = null;
      for (const name of session.outputNames) {
        const t = res[name]!;
        if (t.dims.length === 4 && t.dims[2] === 2) {
          time = t.data as Float32Array;
          dims = t.dims;
        } else if (t.dims.length === 5 && t.dims[2] === 4) freq = t.data as Float32Array;
      }
      if (!time) throw new Error('The model gave no audio output.');
      const ch = dims[2]!;
      const n = dims[3]!;
      const specs = freq ? standaloneMask(freq) : null;
      for (let t = 0; t < nT; t++) {
        const f = specs ? standaloneIspec(specs[t]!, L) : null;
        const [aL, aR] = acc[t]!;
        for (let i = 0; i < len; i++) {
          const w = Math.min(Math.min(i / (stride * 0.5), 1), Math.min((len - i) / (stride * 0.5), 1));
          aL[i]! += (time[t * ch * n + i]! + (f ? f.left[i]! : 0)) * w;
          aR[i]! += (time[t * ch * n + n + i]! + (f ? f.right[i]! : 0)) * w;
          if (t === 0) wsum[i]! += w;
        }
      }
      for (const v of Object.values(res)) v.dispose?.();
      // Samples before the next segment's start are final.
      const final = start + stride >= total ? len : stride;
      for (let t = 0; t < nT; t++) {
        const [aL, aR] = acc[t]!;
        const o = out[t]!;
        for (let i = 0; i < final; i++) {
          const w = wsum[i]! || 1;
          o[(start + i) * 2] = toI16(aL[i]! / w);
          o[(start + i) * 2 + 1] = toI16(aR[i]! / w);
        }
        aL.copyWithin(0, stride);
        aL.fill(0, L - stride);
        aR.copyWithin(0, stride);
        aR.fill(0, L - stride);
      }
      wsum.copyWithin(0, stride);
      wsum.fill(0, L - stride);
      done++;
      post({ type: 'progress', done, total: segments, msPerSegment: (performance.now() - t0) / done });
    }
    await session.release();
    post({ type: 'done', stems: TRACKS.map((name, t) => ({ name, wav: wav(out[t]!, SAMPLE_RATE) })) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

const toI16 = (v: number) => (v >= 1 ? 0x7fff : v <= -1 ? -0x8000 : Math.round(v < 0 ? v * 0x8000 : v * 0x7fff));

function wav(data: Int16Array, sr: number): Blob {
  const h = new DataView(new ArrayBuffer(44));
  const str = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  h.setUint32(4, 36 + data.byteLength, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, 2, true);
  h.setUint32(24, sr, true);
  h.setUint32(28, sr * 4, true);
  h.setUint16(32, 4, true);
  h.setUint16(34, 16, true);
  str(36, 'data');
  h.setUint32(40, data.byteLength, true);
  return new Blob([h.buffer, data.buffer as ArrayBuffer], { type: 'audio/wav' });
}
