import { useMemo, useRef, useState } from 'react';
import { useFrame } from '../frame';
import { effectiveLook, lookAt, roleColor, sectionAt } from '../model/ops';
import type { PaletteRole } from '../model/types';
import { sectionNames } from '../model/project';
import type { Project } from '../model/types';
import { useStore } from '../store';
import { markerColor } from '../timeline/draw';

const W = 1000;
const ROLES: { role: PaletteRole; name: string }[] = [
  { role: 'back', name: 'Back' },
  { role: 'front', name: 'Front' },
  { role: 'accent', name: 'Beams' },
  { role: 'audience', name: 'Audience' },
];
const KEY = 'cuesketch.intensityPanel';

/**
 * The whole song's planned intensity (a ramp per section) over the analysed energy curve, with markers along the bottom.
 * Drawn in a 1000-wide box stretched to fit, so the same picture works on screen and on paper.
 */
export function IntensityGraph(props: { project: Project; duration: number; height?: number; playheadRef?: React.Ref<SVGLineElement>; grid?: boolean }) {
  const { project: p, duration } = props;
  const H = props.height ?? 120;
  const top = 6;
  const bottom = H - 10; // leave a strip for marker ticks
  const y = (v: number) => bottom - (v / 100) * (bottom - top);
  const x = (t: number) => (t / Math.max(0.001, duration)) * W;

  const energy = useMemo(() => {
    const e = p.analysis?.energy;
    if (!e?.values.length) return null;
    const max = Math.max(...e.values) || 1;
    const step = Math.max(1, Math.floor(e.values.length / 400));
    const pts: string[] = [`0,${bottom}`];
    for (let i = 0; i < e.values.length; i += step) pts.push(`${x(i * e.hopSec).toFixed(1)},${y((e.values[i]! / max) * 100).toFixed(1)}`);
    pts.push(`${x(e.values.length * e.hopSec).toFixed(1)},${bottom}`);
    return pts.join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.analysis, duration, H]);

  const steps = p.sections.map((s) => {
    const l = effectiveLook(p.sections, s);
    return { s, a: l.intensity, b: l.intensityEnd };
  });
  const line = steps.map(({ s, a, b }) => `${x(s.start).toFixed(1)},${y(a).toFixed(1)} ${x(s.end).toFixed(1)},${y(b).toFixed(1)}`).join(' ');
  const layers = new Map(p.layers.map((l) => [l.id, l]));

  return (
    <svg className="int-graph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Intensity across the song">
      {(props.grid ?? true) &&
        [25, 50, 75].map((v) => <line key={v} x1="0" x2={W} y1={y(v)} y2={y(v)} className="ig-grid" vectorEffect="non-scaling-stroke" />)}
      {energy && <polygon points={energy} className="ig-energy" />}
      {steps.map(({ s, a, b }) => (
        <polygon
          key={s.id}
          points={`${x(s.start).toFixed(1)},${bottom} ${x(s.start).toFixed(1)},${y(a).toFixed(1)} ${x(s.end).toFixed(1)},${y(b).toFixed(1)} ${x(s.end).toFixed(1)},${bottom}`}
          fill={s.color}
          opacity={s.accepted ? 0.35 : 0.15}
        />
      ))}
      {line && <polyline points={line} className="ig-line" vectorEffect="non-scaling-stroke" />}
      {p.sections.slice(1).map((s) => (
        <line key={s.id} x1={x(s.start)} x2={x(s.start)} y1={top} y2={bottom} className="ig-split" vectorEffect="non-scaling-stroke" />
      ))}
      {p.markers
        .filter((m) => !m.layerId || !layers.get(m.layerId)?.hidden)
        .map((m) =>
          m.kind === 'fx' && m.duration ? (
            <rect key={m.id} x={x(m.time)} width={Math.max(1, x(m.time + m.duration) - x(m.time))} y={bottom + 3} height={H - bottom - 4} fill={markerColor(m, layers)} opacity={0.7} />
          ) : (
            <line key={m.id} x1={x(m.time)} x2={x(m.time)} y1={bottom + 2} y2={H} stroke={markerColor(m, layers)} vectorEffect="non-scaling-stroke" />
          ),
        )}
      {props.playheadRef && <line ref={props.playheadRef} x1="0" x2="0" y1="0" y2={H} className="ig-playhead" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** The graph in the side panel: follows playback, tap to jump, says where you are. */
export function IntensityPanel() {
  const project = useStore((s) => s.project)!;
  const duration = useStore((s) => s.song?.asset.durationSec ?? 1);
  const names = useMemo(() => sectionNames(project.sections), [project.sections]);
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'closed');
  const [now, setNow] = useState<string>('');
  const [roles, setRoles] = useState<{ role: PaletteRole; name: string; hex: string }[]>([]);
  const [feel, setFeel] = useState('');
  const ph = useRef<SVGLineElement>(null);

  useFrame(
    (t) => {
      const x = String((t / duration) * W);
      ph.current?.setAttribute('x1', x);
      ph.current?.setAttribute('x2', x);
      const look = lookAt(project, t);
      setNow(look.section ? `${names.get(look.section.id) ?? ''} · ${look.intensity}%${look.palette ? ` · ${look.palette.name}` : ''}` : '');
      const next = ROLES.flatMap(({ role, name }) => {
        const hex = roleColor(look.palette, role);
        return hex ? [{ role, name, hex }] : [];
      });
      setRoles((prev) => (prev.map((r) => r.hex + r.role).join() === next.map((r) => r.hex + r.role).join() ? prev : next));
      setFeel(look.themes.map((t) => t.name).join(', '));
    },
    [project, names, duration, open],
  );

  const peak = project.sections.reduce<{ name: string; v: number } | null>((best, s) => {
    const l = effectiveLook(project.sections, s);
    const v = Math.max(l.intensity, l.intensityEnd);
    return !best || v > best.v ? { name: names.get(s.id) ?? '', v } : best;
  }, null);

  function seek(e: React.PointerEvent) {
    if (e.type === 'pointermove' && e.buttons === 0) return;
    if (e.type === 'pointerdown') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const t = Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration));
    const s = useStore.getState();
    s.seek(t);
    s.setView({ ...s.view, start: t - s.viewWidth / s.view.pxPerSec / 2 });
    const sec = sectionAt(project.sections, t);
    if (sec && e.type === 'pointerdown') s.select({ kind: 'section', id: sec.id });
  }

  const toggle = () => {
    localStorage.setItem(KEY, open ? 'closed' : 'open');
    setOpen(!open);
  };

  return (
    <section className="int-panel" aria-label="Intensity graph">
      <button className="ip-head" aria-expanded={open} onClick={toggle}>
        <span>Intensity</span>
        <span className="muted small" aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <div className="ip-graph" data-testid="intensity-graph" onPointerDown={seek} onPointerMove={seek}>
            <IntensityGraph project={project} duration={duration} playheadRef={ph} height={80} />
          </div>
          <p className="ip-caption small">
            {project.sections.length ? (
              <>
                <span data-testid="intensity-now">{now || '—'}</span>
                {peak && <span className="muted"> · peak {peak.name} {peak.v}%</span>}
              </>
            ) : (
              <span className="muted">Split the song into sections, then set each one's intensity in the lane under the timeline.</span>
            )}
          </p>
          {(roles.length > 0 || feel) && (
            <div className="ip-look" data-testid="look-now" aria-label="Stage colours now">
              {roles.map((r) => (
                <span key={r.role} className="ip-role" title={`${r.name}: ${r.hex}`}>
                  <i style={{ background: r.hex }} />
                  {r.name}
                </span>
              ))}
              {feel && <span className="ip-feel muted small">{feel}</span>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
