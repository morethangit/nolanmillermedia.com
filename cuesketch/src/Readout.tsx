import { useRef } from 'react';
import { formatTime } from './audio/clock';
import { useFrame } from './frame';
import { useStore } from './store';

export function Readout() {
  const dur = useStore((s) => s.song?.asset.durationSec ?? 0);
  const ref = useRef<HTMLSpanElement>(null);
  useFrame(
    (t) => {
      if (ref.current) ref.current.textContent = formatTime(t);
    },
    [dur],
  );
  return (
    <div className="readout" aria-label="Position">
      <span className="time" ref={ref} data-testid="time">
        0:00.0
      </span>
      <span className="muted dur">/ {formatTime(dur)}</span>
    </div>
  );
}
