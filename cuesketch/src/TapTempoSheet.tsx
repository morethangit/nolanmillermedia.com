import { useEffect, useRef, useState } from 'react';
import { engine } from './audio/AudioEngine';
import { fitTaps } from './model/grid';
import { Sheet } from './Sheet';
import { useStore } from './store';

/** Build a steady grid by tapping along: for songs where detection fails (rubato, live, no drums). */
export function TapTempoSheet(props: { open: boolean; onClose: () => void }) {
  const playing = useStore((s) => s.playing);
  const latency = useStore((s) => s.latencyMs);
  const st = useStore.getState();
  const taps = useRef<number[]>([]);
  const [count, setCount] = useState(0);
  const fit = count >= 4 ? fitTaps(taps.current) : null;

  useEffect(() => {
    if (props.open) {
      taps.current = [];
      setCount(0);
    }
  }, [props.open]);

  function tap(e: React.PointerEvent) {
    if (!engine.playing) return;
    const lag = Math.max(0, Math.min(0.5, (performance.now() - e.timeStamp) / 1000));
    taps.current.push(engine.time - (lag + latency / 1000) * engine.rate);
    setCount(taps.current.length);
  }

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Tap tempo">
      <p>
        Play the song and tap on every beat, starting on <strong>beat 1 of a bar</strong>. Eight taps or more; a missed
        tap is fine.
      </p>
      <div className="row">
        <button className="btn" onClick={() => void st.togglePlay()}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <span className="big-num" data-testid="tap-bpm">
          {fit ? fit.bpm.toFixed(1) : '—'}
        </span>
        <span className="muted small">BPM · {count} taps</span>
      </div>
      <button className="btn mark tapper" onPointerDown={tap} disabled={!playing}>
        {playing ? 'Tap on the beat' : 'Press Play first'}
      </button>
      <div className="row">
        <button
          className="btn primary"
          disabled={!fit || count < 8}
          onClick={() => {
            if (!fit) return;
            st.applyTapGrid(fit.bpm, fit.first);
            props.onClose();
          }}
        >
          Use this grid
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            taps.current = [];
            setCount(0);
          }}
        >
          Start over
        </button>
      </div>
    </Sheet>
  );
}
