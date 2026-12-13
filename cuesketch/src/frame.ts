// One requestAnimationFrame loop for everything that tracks the playhead. It runs only
// while audio plays; when paused, a single frame is drawn after each change.
import { useEffect } from 'react';
import { engine } from './audio/AudioEngine';

type Sub = (time: number) => void;
const subs = new Set<Sub>();
let raf = 0;

function frame() {
  raf = 0;
  const t = engine.time;
  subs.forEach((s) => s(t));
  if (engine.playing) raf = requestAnimationFrame(frame);
}

export function requestFrame() {
  if (!raf) raf = requestAnimationFrame(frame);
}

engine.on(() => requestFrame());

/** Calls `fn(time)` on every frame while playing, and once after any change. */
export function useFrame(fn: Sub, deps: unknown[]) {
  useEffect(() => {
    subs.add(fn);
    requestFrame();
    return () => void subs.delete(fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
