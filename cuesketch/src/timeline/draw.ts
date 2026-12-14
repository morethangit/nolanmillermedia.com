import { formatTime } from '../audio/clock';
import { peakRange, type Peaks } from '../audio/peaks';
import { KIND_COLORS } from '../model/project';
import type { Marker, MarkerLayer, Section } from '../model/types';
import { tickStep, timeToX, type View } from './view';

const cssCache = new Map<string, string>();
let cssTheme = '';
export function css(name: string): string {
  const theme = document.documentElement.dataset.theme ?? '';
  if (theme !== cssTheme) {
    cssCache.clear();
    cssTheme = theme;
  }
  let v = cssCache.get(name);
  if (v === undefined) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    cssCache.set(name, v);
  }
  return v;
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

/** Black or white, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111318' : '#ffffff';
}

export function drawSections(
  ctx: CanvasRenderingContext2D,
  sections: Section[],
  names: Map<string, string>,
  view: View,
  w: number,
  band: { y: number; h: number },
  tint: { y: number; h: number },
) {
  ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textBaseline = 'middle';
  for (const s of sections) {
    const x0 = timeToX(view, s.start);
    const x1 = timeToX(view, s.end);
    if (x1 < 0 || x0 > w) continue;
    // Faint tint behind the waveform so the structure reads at a glance.
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = s.color;
    ctx.fillRect(x0, tint.y, x1 - x0, tint.h);
    ctx.globalAlpha = s.accepted ? 0.92 : 0.35;
    ctx.fillRect(x0 + 1, band.y + 2, Math.max(1, x1 - x0 - 2), band.h - 4);
    ctx.globalAlpha = 1;
    if (!s.accepted) {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = s.color;
      ctx.strokeRect(x0 + 1.5, band.y + 2.5, x1 - x0 - 3, band.h - 5);
      ctx.setLineDash([]);
    }
    const label = (names.get(s.id) ?? '') + (s.linkedTo ? ' ⟲' : '');
    const tx = Math.max(x0, 0) + 6;
    const room = x1 - tx - 4;
    const text = fit(ctx, label, room);
    if (text) {
      ctx.fillStyle = s.accepted ? inkOn(s.color) : css('--text');
      ctx.fillText(text, tx, band.y + band.h / 2 + 0.5);
    }
  }
}

/** A marker's own colour, else its layer's, else its kind's. */
export function markerColor(m: Marker, layers?: Map<string, MarkerLayer>): string {
  return m.color || (m.layerId && layers?.get(m.layerId)?.color) || KIND_COLORS[m.kind];
}

/** A layer's name at the left of its row, on a small backing so it reads over flags. */
export function drawRowLabel(ctx: CanvasRenderingContext2D, name: string, color: string, band: { y: number; h: number }) {
  ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textBaseline = 'middle';
  const w = Math.min(110, ctx.measureText(name).width + 14);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = css('--panel');
  ctx.fillRect(0, band.y + band.h - 13, w, 12);
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillRect(2, band.y + band.h - 10, 6, 6);
  ctx.fillStyle = css('--muted');
  ctx.fillText(fit(ctx, name, 96) || name.slice(0, 1), 11, band.y + band.h - 7);
}

export function drawMarkers(
  ctx: CanvasRenderingContext2D,
  markers: Marker[],
  view: View,
  w: number,
  band: { y: number; h: number },
  through: { y: number; h: number },
  layers?: Map<string, MarkerLayer>,
) {
  const tEnd = view.start + w / view.pxPerSec;
  ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i]!;
    const end = m.time + (m.duration ?? 0);
    if (end < view.start || m.time > tEnd) continue;
    const x = Math.round(timeToX(view, m.time)) + 0.5;
    const c = markerColor(m, layers);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = c;
    ctx.fillRect(x - 0.5, through.y, 1, through.h);
    ctx.globalAlpha = 1;
    if (m.kind === 'fx' && m.duration) {
      // An effect span: a bar across the row from start to end, with its label inside.
      const x1 = Math.round(timeToX(view, end)) + 0.5;
      const y0 = band.y + 3;
      const h = band.h - 6;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(x, y0, x1 - x, h);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y0, x1 - x, h);
      ctx.fillRect(x - 1, y0, 3, h);
      ctx.fillRect(x1 - 2, y0 + 3, 3, h - 6); // grip at the end
      ctx.globalAlpha = 0.25;
      ctx.fillRect(x1 - 0.5, through.y, 1, through.h);
      ctx.globalAlpha = 1;
      const text = fit(ctx, m.label || '', x1 - x - 10);
      if (text) {
        ctx.fillStyle = css('--text');
        ctx.fillText(text, Math.max(x, 0) + 6, y0 + h / 2);
      }
      continue;
    }
    if (m.duration) {
      const x1 = timeToX(view, end);
      ctx.globalAlpha = 0.35;
      ctx.fillRect(x, band.y + band.h - 9, x1 - x, 6);
      ctx.globalAlpha = 1;
    }
    // Flag: a small pennant, with the label beside it up to the next marker.
    ctx.beginPath();
    ctx.moveTo(x - 0.5, band.y + 2);
    ctx.lineTo(x + 9, band.y + 7);
    ctx.lineTo(x - 0.5, band.y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(x - 1, band.y + 2, 2, band.h - 4);
    if (m.label) {
      const next = markers[i + 1];
      const limit = (next ? timeToX(view, next.time) - 4 : w) - (x + 12);
      const text = fit(ctx, m.label, limit);
      if (text) {
        ctx.fillStyle = css('--text');
        ctx.fillText(text, x + 12, band.y + 7);
      }
    }
  }
}

/** The label, shortened with an ellipsis to fit `max` px; '' if not even a few letters fit. */
function fit(ctx: CanvasRenderingContext2D, label: string, max: number): string {
  if (max < 18) return '';
  if (ctx.measureText(label).width <= max) return label;
  let n = label.length;
  while (n > 1 && ctx.measureText(label.slice(0, n) + '…').width > max) n--;
  return n > 1 ? label.slice(0, n) + '…' : '';
}

/** Beat lines (faint) and bar lines with numbers, when they're far enough apart to read. */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  beats: number[],
  downbeats: number[],
  beatOne: number,
  view: View,
  w: number,
  band: { y: number; h: number },
) {
  const tEnd = view.start + w / view.pxPerSec;
  const beatPx = beats.length > 1 ? ((beats[beats.length - 1]! - beats[0]!) / (beats.length - 1)) * view.pxPerSec : 0;
  ctx.fillStyle = css('--grid');
  if (beatPx >= 8)
    for (const b of beats) {
      if (b < view.start || b > tEnd) continue;
      ctx.fillRect(Math.round(timeToX(view, b)), band.y, 1, band.h);
    }
  const barPx = downbeats.length > 1 ? ((downbeats[downbeats.length - 1]! - downbeats[0]!) / (downbeats.length - 1)) * view.pxPerSec : 0;
  if (barPx < 4) return;
  const one = downbeats.findIndex((d) => Math.abs(d - beatOne) < 1e-3);
  const every = barPx >= 28 ? 1 : barPx >= 14 ? 2 : barPx >= 7 ? 4 : 8;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'top';
  for (let i = 0; i < downbeats.length; i++) {
    const d = downbeats[i]!;
    if (d < view.start - 1 || d > tEnd) continue;
    const bar = i - (one < 0 ? 0 : one) + 1;
    const x = Math.round(timeToX(view, d));
    ctx.fillStyle = css('--grid-bar');
    ctx.fillRect(x, band.y, 1, band.h);
    if ((bar - 1) % every === 0) {
      ctx.fillStyle = css('--muted');
      ctx.fillText(String(bar), x + 3, band.y + 2);
    }
  }
}

/** Analysed energy as a filled curve in its lane. */
export function drawEnergy(ctx: CanvasRenderingContext2D, energy: { hopSec: number; values: number[] }, view: View, w: number, band: { y: number; h: number }) {
  if (!energy.values.length) return;
  const dpr = ctx.getTransform().a;
  const cols = Math.ceil(w * dpr);
  ctx.beginPath();
  ctx.moveTo(0, band.y + band.h);
  for (let c = 0; c <= cols; c++) {
    const x = c / dpr;
    const t = view.start + x / view.pxPerSec;
    const v = energy.values[Math.min(energy.values.length - 1, Math.max(0, Math.round(t / energy.hopSec)))] ?? 0;
    ctx.lineTo(x, band.y + band.h - 2 - v * (band.h - 6));
  }
  ctx.lineTo(w, band.y + band.h);
  ctx.closePath();
  ctx.fillStyle = css('--energy');
  ctx.fill();
}

/**
 * Each section's planned intensity (0–100) as a line from its start point to its end point over the energy curve:
 * flat for a steady section, sloped for a build or a drop. Points are drawn where they can be grabbed.
 */
export function drawIntensity(
  ctx: CanvasRenderingContext2D,
  sections: Section[],
  level: (s: Section) => { intensity: number; intensityEnd: number },
  view: View,
  w: number,
  band: { y: number; h: number },
  selectedId?: string,
) {
  const top = band.y + 5;
  const span = band.h - 10;
  const yOf = (v: number) => top + span * (1 - v / 100);
  const bottom = band.y + band.h;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'top';
  for (const s of sections) {
    const x0 = timeToX(view, s.start);
    const x1 = timeToX(view, s.end);
    if (x1 < 0 || x0 > w) continue;
    const { intensity: a, intensityEnd: b } = level(s);
    const ya = yOf(a);
    const yb = yOf(b);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.moveTo(x0 + 1, bottom);
    ctx.lineTo(x0 + 1, ya);
    ctx.lineTo(x1 - 1, yb);
    ctx.lineTo(x1 - 1, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = s.accepted ? 1 : 0.5;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x0 + 1, ya);
    ctx.lineTo(x1 - 1, yb);
    ctx.stroke();
    if (x1 - x0 > 18) {
      const sel = s.id === selectedId;
      for (const [x, y] of [
        [x0 + 5, ya],
        [x1 - 5, yb],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x, y, sel ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = sel ? css('--text') : s.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = css('--panel');
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (x1 - x0 > 44) {
      ctx.fillStyle = css('--text');
      ctx.fillText(a === b ? String(a) : `${a}→${b}`, Math.max(x0, 0) + 10, Math.min(Math.max(ya, yb) + 4, bottom - 12));
    }
  }
}

/** The palette lane: each stretch as its palette's colours stacked top to bottom, with its name. */
export function drawPaletteLane(
  ctx: CanvasRenderingContext2D,
  regions: { id: string; start: number; end: number; palette?: { name: string; colors: { hex: string }[] } }[],
  view: View,
  w: number,
  band: { y: number; h: number },
) {
  ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textBaseline = 'middle';
  for (const r of regions) {
    const x0 = Math.max(-2, timeToX(view, r.start));
    const x1 = Math.min(w + 2, timeToX(view, r.end));
    if (x1 < 0 || x0 > w) continue;
    const y = band.y + 3;
    const h = band.h - 6;
    const cols = r.palette?.colors ?? [];
    if (cols.length) {
      const k = h / cols.length;
      cols.forEach((c, i) => {
        ctx.fillStyle = c.hex;
        ctx.fillRect(x0 + 1, y + i * k, x1 - x0 - 2, Math.ceil(k));
      });
    } else {
      ctx.strokeStyle = css('--line');
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x0 + 1.5, y + 0.5, x1 - x0 - 3, h - 1);
      ctx.setLineDash([]);
    }
    const label = r.palette ? r.palette.name : 'No palette: tap to pick one';
    const room = x1 - Math.max(x0, 0) - 12;
    if (room > 24) {
      const text = fit(ctx, label, room) || '';
      if (!text) continue;
      const tw = ctx.measureText(text).width;
      const lx = Math.max(x0, 0) + 6;
      if (r.palette) {
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = css('--panel');
        ctx.fillRect(lx - 3, y + h / 2 - 8, tw + 6, 16);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = r.palette ? css('--text') : css('--muted');
      ctx.fillText(text, lx, y + h / 2);
    }
    // Boundary grip.
    if (r.start > 0) {
      ctx.fillStyle = css('--text');
      ctx.fillRect(Math.round(x0) - 1, band.y, 2, band.h);
    }
  }
}
