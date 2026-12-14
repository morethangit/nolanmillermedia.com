import { useEffect, useRef } from 'react';
import { useFrame } from '../frame';
import { lookAt } from '../model/ops';
import type { Project } from '../model/types';
import { useStore } from '../store';
import { css, prepare } from '../timeline/draw';

const H = 30;

/**
 * The whole song as one band of colour: each section's palette (or a look-change marker's, from where it falls),
 * stacked top to bottom, dimmed by the section's intensity. Tap to jump there.
 */
export function LookStrip() {
  const project = useStore((s) => s.project)!;
  const duration = useStore((s) => s.song?.asset.durationSec ?? 1);
  const width = useStore((s) => s.viewWidth);
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const theme = document.documentElement.dataset.theme;

  useEffect(() => {
    const ctx = prepare(base.current!, width, H);
    drawStrip(ctx, project, duration, width);
  }, [project, duration, width, theme]);

  useFrame(
    (t) => {
      const ctx = prepare(top.current!, width, H);
      ctx.fillStyle = css('--playhead');
      ctx.fillRect(Math.round((t / duration) * width) - 1, 0, 2, H);
    },
    [width, duration, theme],
  );

  function seek(e: React.PointerEvent) {
    if (e.type === 'pointermove' && e.buttons === 0) return;
    if (e.type === 'pointerdown') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const t = Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration));
    const s = useStore.getState();
    s.seek(t);
    s.setView({ ...s.view, start: t - s.viewWidth / s.view.pxPerSec / 2 });
  }

  return (
    <div className="look-strip" aria-label="Look strip: the whole song's palettes">
      <canvas ref={base} />
      <canvas ref={top} className="top" data-testid="look-strip" onPointerDown={seek} onPointerMove={seek} />
      {!project.sections.some((x) => x.paletteId) && !project.markers.some((m) => m.paletteId) && (
        <span className="strip-hint">Looks: give a section a palette and the song's colours show here</span>
      )}
    </div>
  );
}

/** One column per pixel; runs of the same look are drawn as one block. */
export function drawStrip(ctx: CanvasRenderingContext2D, p: Project, duration: number, w: number) {
  type Col = { key: string; colors: string[]; dim: number; empty: boolean };
  const cols: Col[] = [];
  for (let x = 0; x < w; x++) {
    const t = ((x + 0.5) / w) * duration;
    const look = lookAt(p, t);
    const colors = look.palette?.colors.map((c) => c.hex) ?? (look.section ? [look.section.color] : []);
    const dim = look.section ? 1 - look.intensity / 100 : 1;
    cols.push({ key: `${look.section?.id}|${look.palette?.id}|${look.intensity}`, colors, dim, empty: !look.palette });
  }
  let start = 0;
  for (let x = 1; x <= w; x++) {
    if (x < w && cols[x]!.key === cols[start]!.key) continue;
    const c = cols[start]!;
    const bw = x - start;
    if (c.colors.length) {
      const band = H / c.colors.length;
      c.colors.forEach((hex, i) => {
        ctx.globalAlpha = c.empty ? 0.25 : 1;
        ctx.fillStyle = hex;
        ctx.fillRect(start, i * band, bw, band + 0.5);
      });
      ctx.globalAlpha = c.empty ? 0 : c.dim * 0.7;
      ctx.fillStyle = '#000';
      ctx.fillRect(start, 0, bw, H);
      ctx.globalAlpha = 1;
    }
    // A thin gap where the look changes.
    if (start > 0) ctx.clearRect(start, 0, 1, H);
    start = x;
  }
}
