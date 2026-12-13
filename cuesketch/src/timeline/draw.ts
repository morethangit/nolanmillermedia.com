import { formatTime } from '../audio/clock';
import { peakRange, type Peaks } from '../audio/peaks';
import { tickStep, timeToX, type View } from './view';

export function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Size a canvas's backing store to its CSS box at device pixel ratio; returns a context in CSS pixels. */
export function prepare(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/** Draw min/max columns for [view.start, view.start + w/pps) into a band of height h at y. */
export function drawWave(ctx: CanvasRenderingContext2D, peaks: Peaks, view: View, w: number, y: number, h: number, color: string) {
  const dpr = ctx.getTransform().a;
  const cols = Math.ceil(w * dpr);
  const mid = y + h / 2;
  const amp = h / 2 - 1;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let c = 0; c < cols; c++) {
    const x = c / dpr;
    const t0 = view.start + x / view.pxPerSec;
    const t1 = view.start + (x + 1 / dpr) / view.pxPerSec;
    const [lo, hi] = peakRange(peaks, t0, t1);
    const top = mid - hi * amp;
    const bot = mid - lo * amp;
    ctx.rect(x, top, 1 / dpr, Math.max(1 / dpr, bot - top));
  }
  ctx.fill();
}

export function drawRuler(ctx: CanvasRenderingContext2D, view: View, w: number, h: number, duration: number) {
  const step = tickStep(view.pxPerSec);
  const minor = step / 5;
  ctx.fillStyle = css('--muted');
  ctx.strokeStyle = css('--line');
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  const t0 = Math.floor(view.start / minor) * minor;
  const tEnd = Math.min(duration, view.start + w / view.pxPerSec);
  ctx.beginPath();
  for (let t = t0; t <= tEnd + 1e-9; t += minor) {
    const x = Math.round(timeToX(view, t)) + 0.5;
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    ctx.moveTo(x, major ? h - 10 : h - 4);
    ctx.lineTo(x, h);
    if (major) ctx.fillText(formatTime(t, step < 1 ? 1 : 0), x + 4, h / 2 - 2);
  }
  ctx.stroke();
}
