import { useEffect, useLayoutEffect, useRef } from 'react';
import { formatTime } from '../audio/clock';
import { requestFrame, useFrame } from '../frame';
import { useStore } from '../store';
import { css, drawRuler, drawWave, prepare } from './draw';
import { clampView, timeToX, xToTime, zoomAt, type View } from './view';

const RULER = 22;
const MINI = 40;

type Gesture =
  | { kind: 'idle' }
  | { kind: 'pending'; x: number; y: number; timer: number } // touch down, not yet a tap/pan/long-press
  | { kind: 'pan'; x0: number; view0: View }
  | { kind: 'scrub' }
  | { kind: 'select'; anchor: number }
  | { kind: 'pinch'; d0: number; mid0: number; view0: View };

export function Timeline() {
  const song = useStore((s) => s.song)!;
  const view = useStore((s) => s.view);
  const width = useStore((s) => s.viewWidth);
  const selection = useStore((s) => s.selection);
  const loopOn = useStore((s) => s.loopOn);
  const duration = song.asset.durationSec;

  const boxRef = useRef<HTMLDivElement>(null);
  const miniBase = useRef<HTMLCanvasElement>(null);
  const miniTop = useRef<HTMLCanvasElement>(null);
  const waveBase = useRef<HTMLCanvasElement>(null);
  const waveTop = useRef<HTMLCanvasElement>(null);
  const hoverX = useRef<number | null>(null);
  const gesture = useRef<Gesture>({ kind: 'idle' });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const theme = document.documentElement.dataset.theme;

  // Track width.
  useLayoutEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(([e]) => useStore.getState().setViewWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const waveH = () => waveBase.current?.clientHeight ?? 140;

  // Static layers: redraw when the view, size, song or theme changes.
  useEffect(() => {
    const h = waveH();
    const ctx = prepare(waveBase.current!, width, h);
    drawRuler(ctx, view, width, RULER, duration);
    ctx.fillStyle = css('--line');
    ctx.fillRect(0, RULER + (h - RULER) / 2, width, 1);
    drawWave(ctx, song.peaks, view, width, RULER + 4, h - RULER - 8, css('--wave'));
  }, [song, view, width, theme, duration]);

  useEffect(() => {
    const ctx = prepare(miniBase.current!, width, MINI);
    drawWave(ctx, song.peaks, { start: 0, pxPerSec: width / duration }, width, 2, MINI - 4, css('--wave-dim'));
  }, [song, width, theme, duration]);

  // Moving layers: playhead, selection, hover, viewport box.
  useFrame(
    (t) => {
      useStore.getState().tick(t);
      const v = useStore.getState().view;
      const h = waveH();
      const ctx = prepare(waveTop.current!, width, h);
      if (selection) {
        const a = timeToX(v, selection.start);
        const b = timeToX(v, selection.end);
        ctx.fillStyle = loopOn ? css('--sel-loop') : css('--sel');
        ctx.fillRect(a, RULER, b - a, h - RULER);
        ctx.fillStyle = css('--accent');
        ctx.fillRect(a, 0, 1.5, h);
        ctx.fillRect(b - 1.5, 0, 1.5, h);
      }
      if (hoverX.current !== null) {
        ctx.fillStyle = css('--muted');
        ctx.fillRect(hoverX.current, RULER, 1, h - RULER);
        const label = formatTime(xToTime(v, hoverX.current), 2);
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(label).width + 8;
        const lx = Math.min(hoverX.current + 4, width - tw);
        ctx.fillStyle = css('--panel-2');
        ctx.fillRect(lx, RULER + 2, tw, 16);
        ctx.fillStyle = css('--text');
        ctx.textBaseline = 'middle';
        ctx.fillText(label, lx + 4, RULER + 10);
      }
      const px = timeToX(v, t);
      ctx.fillStyle = css('--playhead');
      ctx.fillRect(Math.round(px) - 1, 0, 2, h);
      ctx.beginPath();
      ctx.moveTo(px - 6, 0);
      ctx.lineTo(px + 6, 0);
      ctx.lineTo(px, 8);
      ctx.fill();

      const m = prepare(miniTop.current!, width, MINI);
      const k = width / duration;
      m.strokeStyle = css('--text');
      m.lineWidth = 1;
      m.strokeRect(v.start * k + 0.5, 0.5, Math.max(4, (width / v.pxPerSec) * k) - 1, MINI - 1);
      if (selection) {
        m.fillStyle = loopOn ? css('--sel-loop') : css('--sel');
        m.fillRect(selection.start * k, 0, (selection.end - selection.start) * k, MINI);
      }
      m.fillStyle = css('--playhead');
      m.fillRect(Math.round(t * k) - 1, 0, 2, MINI);
    },
    [width, selection, loopOn, theme, view, song],
  );

  // Wheel: Ctrl/⌘ or trackpad pinch zooms, horizontal scroll pans. Needs a non-passive listener.
  useEffect(() => {
    const el = waveTop.current!;
    const onWheel = (e: WheelEvent) => {
      const s = useStore.getState();
      const x = e.offsetX;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        s.setView(zoomAt(s.view, Math.exp(-e.deltaY * 0.01), x, s.viewWidth, duration), true);
      } else {
        const dx = e.shiftKey ? e.deltaY : e.deltaX;
        if (Math.abs(dx) < Math.abs(e.deltaY) && !e.shiftKey) return; // vertical scroll: let the page scroll
        e.preventDefault();
        s.setView({ ...s.view, start: s.view.start + dx / s.view.pxPerSec }, true);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [duration]);

  const localX = (e: { clientX: number }) => e.clientX - waveTop.current!.getBoundingClientRect().left;
  const timeAt = (x: number) => Math.max(0, Math.min(duration, xToTime(useStore.getState().view, x)));

  function onDown(e: React.PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x = localX(e);
    pointers.current.set(e.pointerId, { x, y: e.clientY });
    const g = gesture.current;
    if (g.kind === 'pending') clearTimeout(g.timer);
    const s = useStore.getState();

    if (pointers.current.size === 2) {
      const [p, q] = two(pointers.current);
      gesture.current = { kind: 'pinch', d0: Math.max(10, Math.abs(p.x - q.x)), mid0: (p.x + q.x) / 2, view0: s.view };
      return;
    }
    if (e.pointerType === 'touch') {
      const timer = window.setTimeout(() => {
        // Long press: start a selection at the finger.
        gesture.current = { kind: 'select', anchor: timeAt(x) };
        navigator.vibrate?.(10);
      }, 450);
      gesture.current = { kind: 'pending', x, y: e.clientY, timer };
    } else if (e.shiftKey) {
      gesture.current = { kind: 'select', anchor: timeAt(x) };
    } else {
      gesture.current = { kind: 'scrub' };
      s.seek(timeAt(x));
    }
  }

  function onMove(e: React.PointerEvent) {
    const x = localX(e);
    const s = useStore.getState();
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      hoverX.current = x;
      requestFrame();
      return;
    }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x, y: e.clientY });
    const g = gesture.current;
    switch (g.kind) {
      case 'pending':
        if (Math.hypot(x - g.x, e.clientY - g.y) > 8) {
          clearTimeout(g.timer);
          gesture.current = { kind: 'pan', x0: g.x, view0: s.view };
          s.setView({ ...s.view, start: s.view.start - (x - g.x) / s.view.pxPerSec }, true);
        }
        break;
      case 'pan':
        s.setView({ ...g.view0, start: g.view0.start - (x - g.x0) / g.view0.pxPerSec }, true);
        break;
      case 'scrub':
        s.seek(timeAt(x));
        break;
      case 'select': {
        const t = timeAt(x);
        s.setSelection({ start: Math.min(g.anchor, t), end: Math.max(g.anchor, t) });
        requestFrame();
        break;
      }
      case 'pinch': {
        const [p, q] = two(pointers.current);
        const d = Math.max(10, Math.abs(p.x - q.x));
        const mid = (p.x + q.x) / 2;
        const z = zoomAt(g.view0, d / g.d0, g.mid0, s.viewWidth, duration);
        s.setView(clampView({ ...z, start: z.start - (mid - g.mid0) / z.pxPerSec }, s.viewWidth, duration), true);
        break;
      }
    }
  }

  function onUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g.kind === 'pending') {
      clearTimeout(g.timer);
      useStore.getState().seek(timeAt(g.x)); // a tap
    }
    gesture.current = { kind: 'idle' };
  }

  function onLeave() {
    hoverX.current = null;
    requestFrame();
  }

  function miniSeek(e: React.PointerEvent) {
    if (e.type === 'pointermove' && e.buttons === 0) return;
    if (e.type === 'pointerdown') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const t = Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration));
    const s = useStore.getState();
    s.setView({ ...s.view, start: t - s.viewWidth / s.view.pxPerSec / 2 });
    s.seek(t);
  }

  return (
    <div className="timeline" ref={boxRef}>
      <div className="minimap" aria-label="Song overview">
        <canvas ref={miniBase} />
        <canvas ref={miniTop} className="top" data-testid="minimap" onPointerDown={miniSeek} onPointerMove={miniSeek} />
      </div>
      <div className="wave" aria-label="Waveform">
        <canvas ref={waveBase} />
        <canvas
          ref={waveTop}
          className="top"
          data-testid="waveform"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={onLeave}
        />
      </div>
    </div>
  );
}

function two(m: Map<number, { x: number; y: number }>): [{ x: number }, { x: number }] {
  const [p = { x: 0 }, q = { x: 0 }] = [...m.values()];
  return [p, q];
}
