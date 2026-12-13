import { useId, useMemo, useState } from 'react';
import { useFrame } from '../frame';
import { sectionNames } from '../model/project';
import { useStore } from '../store';
import { BEAMS, reduced, stageFrame, type StageFrame } from './stage';

const KEY = 'cuesketch.stagePreview';

/** A simple 2D stage that recolours from the plan as the song plays. Illustrative only. */
export function StagePreview() {
  const project = useStore((s) => s.project)!;
  const names = useMemo(() => sectionNames(project.sections), [project.sections]);
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'closed');
  const [f, setF] = useState<StageFrame | null>(null);
  const id = useId().replace(/:/g, '');

  useFrame(
    (t) => {
      if (open) setF(stageFrame(project, t, names, reduced()));
    },
    [project, names, open],
  );

  const toggle = () => {
    localStorage.setItem(KEY, open ? 'closed' : 'open');
    setOpen(!open);
  };

  const lv = f?.level ?? 0;
  return (
    <section className="stage-preview" aria-label="Stage preview">
      <button className="sp-head" aria-expanded={open} onClick={toggle}>
        <span>Stage preview</span>
        <span className="muted small" aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && f && (
        <>
          <svg viewBox="0 0 320 180" role="img" aria-label={describe(f)} data-testid="stage-preview" data-back={f.back} data-level={lv.toFixed(2)}>
            <defs>
              <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={f.back} stopOpacity={0.15 + 0.85 * lv} />
                <stop offset="1" stopColor={f.back} stopOpacity={0.05 + 0.3 * lv} />
              </linearGradient>
              <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={f.accent} stopOpacity="0.95" />
                <stop offset="1" stopColor={f.accent} stopOpacity="0.05" />
              </linearGradient>
              <radialGradient id={`${id}f`} cx="0.5" cy="0.5" r="0.5">
                <stop offset="0" stopColor={f.front} stopOpacity={0.9 * lv} />
                <stop offset="1" stopColor={f.front} stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="320" height="180" fill="#05060a" />
            <rect width="320" height="122" fill={`url(#${id}w)`} />
            {f.beams.map((b, k) => {
              const x = BEAMS[k]!;
              const dx = b.sway;
              return (
                <polygon
                  key={k}
                  points={`${x - 2},16 ${x + 2},16 ${x + dx + 16},122 ${x + dx - 16},122`}
                  fill={`url(#${id}b)`}
                  opacity={Math.min(1, b.level * 0.9)}
                  style={{ mixBlendMode: 'screen' }}
                />
              );
            })}
            <rect x="10" y="11" width="300" height="5" rx="1" fill="#2a2d36" />
            {BEAMS.map((x) => (
              <rect key={x} x={x - 4} y="14" width="8" height="5" rx="1" fill="#3a3e4a" />
            ))}
            <rect y="122" width="320" height="20" fill="#14161c" />
            <ellipse cx="160" cy="124" rx="150" ry="26" fill={`url(#${id}f)`} />
            {[110, 160, 210].map((x) => (
              <g key={x} fill="#0a0b0f">
                <circle cx={x} cy="92" r="6" />
                <rect x={x - 8} y="99" width="16" height="25" rx="5" />
              </g>
            ))}
            {Array.from({ length: 16 }, (_, k) => {
              const x = 12 + k * 19.5;
              const y = 160 + (k % 2) * 4;
              const lit = f.audience && lv > 0;
              return (
                <g key={k} fill={lit ? f.audience! : '#101216'} opacity={lit ? 0.35 + 0.6 * lv : 1}>
                  <circle cx={x} cy={y} r="6" />
                  <rect x={x - 9} y={y + 6} width="18" height="14" rx="6" />
                </g>
              );
            })}
            {f.flash && <rect width="320" height="180" fill={f.flash} opacity="0.45" style={{ mixBlendMode: 'screen' }} />}
          </svg>
          <p className="sp-caption small">
            {f.section ? (
              <>
                <b>{f.section}</b> · {f.palette ?? 'no palette'} · {f.intensity}%{f.themes.length ? ` · ${f.themes.join(', ')}` : ''}
              </>
            ) : (
              <span className="muted">No section here yet.</span>
            )}
          </p>
        </>
      )}
    </section>
  );
}

function describe(f: StageFrame) {
  if (!f.section) return 'Stage preview: dark, no section here';
  return `Stage preview: ${f.section}, ${f.palette ?? 'no palette'}, intensity ${f.intensity}%`;
}
