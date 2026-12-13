/// <reference lib="webworker" />
import { analyze } from './analyze';

export type AnalysisRequest = { x: Float32Array; sr: number; beatsPerBar: number };
export type AnalysisMessage =
  | { type: 'progress'; stage: string; fraction: number }
  | { type: 'done'; result: ReturnType<typeof analyze> }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<AnalysisRequest>) => {
  const { x, sr, beatsPerBar } = e.data;
  let last = 0;
  try {
    const result = analyze(x, sr, {
      beatsPerBar,
      progress: (stage, fraction) => {
        const now = performance.now();
        if (now - last > 80 || fraction >= 1) {
          last = now;
          self.postMessage({ type: 'progress', stage, fraction } satisfies AnalysisMessage);
        }
      },
    });
    self.postMessage({ type: 'done', result } satisfies AnalysisMessage);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) } satisfies AnalysisMessage);
  }
};
