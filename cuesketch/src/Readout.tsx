import { useRef } from 'react';
import { formatTime } from './audio/clock';
import { useFrame } from './frame';
import { barBeat, beatsPerBar } from './model/grid';
import { useStore } from './store';

const FOUR_FOUR: [number, number] = [4, 4];

export function Readout() {
  const dur = useStore((s) => s.song?.asset.durationSec ?? 0);
  const analysis = useStore((s) => s.project?.analysis);
  const beatOne = useStore((s) => s.project?.downbeatOffset ?? 0);
  const ts = useStore((s) => s.project?.timeSignature) ?? FOUR_FOUR;
  const timeRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const bpb = beatsPerBar(ts);
  useFrame(
    (t) => {
      if (timeRef.current) timeRef.current.textContent = formatTime(t);
      if (barRef.current) {
        const bb = analysis?.beats.length ? barBeat(analysis.beats, beatOne, bpb, t) : null;
        barRef.current.textContent = bb ? `${bb.bar}.${bb.beat}` : '–.–';
      }
    },
    [dur, analysis, beatOne, bpb],
  );
  return (
    <div className="readout" aria-label="Position">
      <span className="time" ref={timeRef} data-testid="time">
        0:00.0
      </span>
      <span className="muted dur">/ {formatTime(dur)}</span>
      <span className="barbeat" ref={barRef} data-testid="barbeat" title="Bar.beat">
        –.–
      </span>
      {analysis && analysis.bpm > 0 && (
        <span className="muted tempo" data-testid="bpm-readout">
          {Math.round(analysis.bpm * 10) / 10} BPM{analysis.key ? ` · ${analysis.key}` : ''}
        </span>
      )}
    </div>
  );
}
