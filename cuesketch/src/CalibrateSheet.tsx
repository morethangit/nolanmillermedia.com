import { useEffect, useRef, useState } from 'react';
import { engine } from './audio/AudioEngine';
import { INTERVAL, latencyFromTaps } from './audio/latency';
import { Sheet } from './Sheet';
import { useStore } from './store';

const CLICKS = 20;
const WARMUP = 4; // ignore the first taps while the user finds the beat

export function CalibrateSheet(props: { open: boolean; onClose: () => void }) {
  const latency = useStore((s) => s.latencyMs);
  const setLatency = useStore((s) => s.setLatency);
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [result, setResult] = useState<number | null>(null);
  const [count, setCount] = useState(0);
  const clicks = useRef<number[]>([]);
  const taps = useRef<number[]>([]);
  const timer = useRef(0);

  useEffect(() => {
    if (!props.open) stop();
    return stop;
  }, [props.open]);

  function stop() {
    clearTimeout(timer.current);
    setPhase((p) => (p === 'running' ? 'idle' : p));
  }

  async function start() {
    engine.pause();
    const ctx = engine.context();
    if (ctx.state !== 'running') await ctx.resume();
    const t0 = ctx.currentTime + 0.5;
    clicks.current = [];
    taps.current = [];
    setCount(0);
    for (let i = 0; i < CLICKS; i++) {
      const at = t0 + i * INTERVAL;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = i % 4 === 0 ? 1500 : 1000;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.6, at + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
      osc.connect(g).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.06);
      clicks.current.push(at);
    }
    setPhase('running');
    timer.current = window.setTimeout(finish, (0.5 + CLICKS * INTERVAL + 0.4) * 1000);
  }

  function finish() {
    const r = latencyFromTaps(taps.current.slice(WARMUP), clicks.current);
    setResult(r);
    setPhase('done');
  }

  function tap(e: React.PointerEvent) {
    if (phase !== 'running') return;
    const ctx = engine.context();
    const lag = (performance.now() - e.timeStamp) / 1000; // time between the touch and this handler
    taps.current.push(ctx.currentTime - lag);
    setCount((c) => c + 1);
  }

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Calibrate tap timing">
      <p>
        Everyone taps a little late, and phones and Bluetooth speakers add delay. Tap along to 20 clicks and CueSketch will
        place your markers that much earlier.
      </p>
      <p className="muted small">
        Current offset: <strong data-testid="latency">{latency} ms</strong>. Use the same speakers or headphones you mark with.
      </p>
      {phase !== 'running' && (
        <button className="btn primary" onClick={() => void start()}>
          {phase === 'done' ? 'Try again' : 'Start clicks'}
        </button>
      )}
      {phase === 'running' && (
        <button className="btn mark tapper" onPointerDown={tap}>
          Tap with the click ({count})
        </button>
      )}
      {phase === 'done' &&
        (result === null ? (
          <p className="warn-text">Not enough taps landed near the clicks. Try again and tap on each click.</p>
        ) : (
          <div className="row">
            <span>
              You tap <strong>{Math.round(result)} ms</strong> {result >= 0 ? 'after' : 'before'} the sound.
            </span>
            <button
              className="btn primary"
              onClick={() => {
                setLatency(result);
                props.onClose();
              }}
            >
              Use this
            </button>
          </div>
        ))}
      {latency !== 0 && phase !== 'running' && (
        <button className="btn small ghost" onClick={() => setLatency(0)}>
          Reset to 0
        </button>
      )}
    </Sheet>
  );
}
