// Runs the analysis in a worker. Cancelling terminates the worker outright.
import type { AnalysisResult } from './analyze';
import { mixdown } from './dsp';
import type { AnalysisMessage, AnalysisRequest } from './worker';

export type AnalysisJob = { promise: Promise<AnalysisResult>; cancel(): void };

export function runAnalysis(buffer: AudioBuffer, beatsPerBar: number, onProgress: (stage: string, fraction: number) => void): AnalysisJob {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let reject: (e: Error) => void = () => {};
  const promise = new Promise<AnalysisResult>((res, rej) => {
    reject = rej;
    worker.onmessage = (e: MessageEvent<AnalysisMessage>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.stage, m.fraction);
      else {
        worker.terminate();
        if (m.type === 'done') res(m.result);
        else rej(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      rej(new Error(e.message || 'Analysis failed'));
    };
  });
  // Mix to mono at ~22 kHz here (cheap), then hand the samples over without copying.
  const chans = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const { data, sampleRate } = mixdown(chans, buffer.sampleRate);
  worker.postMessage({ x: data, sr: sampleRate, beatsPerBar } satisfies AnalysisRequest, [data.buffer]);
  return {
    promise,
    cancel() {
      worker.terminate();
      reject(new Error('cancelled'));
    },
  };
}
