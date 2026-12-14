import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { formatTime } from '../audio/clock';
import { requestFrame, useFrame } from '../frame';
import { effectiveLook, looksOf, moveBoundary, moveLookStart, sectionAt, setLook, updateMarker } from '../model/ops';
import { sectionNames } from '../model/project';
import type { Marker, MarkerLayer, Project } from '../model/types';
import { useStore } from '../store';
import { mixerGains } from '../audio/stems';
import { css, drawEnergy, drawGrid, drawIntensity, drawPaletteLane, drawMarkers, drawRowLabel, drawRuler, drawSections, drawWave, markerColor, prepare } from './draw';
import { clampView, timeToX, xToTime, zoomAt, type View } from './view';

export const RULER = 22;
export const SECTIONS = 34;
export const MARKERS = 34; // one row of markers
export const ROW = 24; // each row when there are marker layers
export const ENERGY = 44; // the intensity lane, drawn over the energy curve
const MINI = 40;
export const STEM = 30; // each stem lane
export const PAL = 30; // the palette lane

/** The marker rows: the general row (layer null), then each shown layer. */
type Row = { layer: MarkerLayer | null; markers: Marker[] };

type Band = 'ruler' | 'sections' | 'wave' | 'stems' | 'markers' | 'energy' | 'palettes';

/** Intensity for a y inside the lane, in steps of 5. */
const levelAt = (y: number, band: { y: number; h: number }) => Math.max(0, Math.min(100, Math.round(((band.y + band.h - 2 - y) / (band.h - 6)) * 20) * 5));

type Gesture =
  | { kind: 'idle' }
  // Pointer down, not yet a tap or a drag. A tap runs onTap; a drag pans; a long press (wave, touch) selects.
  | { kind: 'pending'; x: number; y: number; timer: number; onTap: () => void }
  | { kind: 'pan'; x0: number; view0: View }
  | { kind: 'scrub' }
  | { kind: 'select'; anchor: number }
  | { kind: 'pinch'; d0: number; mid0: number; view0: View }
  | { kind: 'edge'; leftId: string; key: string }
  // which: the start point, the end point, or both (drag the middle of the line to move it up and down whole)
  | { kind: 'intensity'; id: string; key: string; which: 'start' | 'end' | 'both'; a0: number; b0: number; y0: number }
  | { kind: 'lookEdge'; id: string; key: string }
  | { kind: 'marker'; id: string; x0: number; t0: number; moved: boolean; key: string }
  | { kind: 'spanEnd'; id: string; key: string };

let gestureSeq = 0;

export function Timeline() {
  const song = useStore((s) => s.song)!;
  const project = useStore((s) => s.project)!;
  const view = useStore((s) => s.view);
  const width = useStore((s) => s.viewWidth);
  const selection = useStore((s) => s.selection);
  const loopOn = useStore((s) => s.loopOn);
  const selected = useStore((s) => s.selected);
  const duration = song.asset.durationSec;
  const names = useMemo(() => sectionNames(project.sections), [project.sections]);
  const layerMap = useMemo(() => new Map(project.layers.map((l) => [l.id, l])), [project.layers]);
  const rows = useMemo<Row[]>(() => {
    const shown = project.layers.filter((l) => !l.hidden);
    const known = new Set(project.layers.map((l) => l.id));
    const general = project.markers.filter((m) => !m.layerId || !known.has(m.layerId));
    if (!project.layers.length) return [{ layer: null, markers: general }];
    return [{ layer: null, markers: general }, ...shown.map((l) => ({ layer: l, markers: project.markers.filter((m) => m.layerId === l.id) }))];
  }, [project.layers, project.markers]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const markersH = rows.length === 1 ? MARKERS : rows.length * ROW;
  const showStems = useStore((s) => s.showStems);
  const stems = useMemo(() => (showStems && song.stemPeaks ? project.audio.stems.filter((x) => song.stemPeaks![x.id]) : []), [showStems, song.stemPeaks, project.audio.stems]);
  const stemsH = stems.length * STEM;
  const gains = useMemo(() => mixerGains(project.audio), [project.audio]);
  const stemsRef = useRef(stems);
  stemsRef.current = stems;
  const activeLayer = useStore((s) => s.activeLayer);
  const lookRegions = useMemo(() => {
    const l = looksOf(project);
    return l.map((r, i) => ({ id: r.id, start: r.start, end: l[i + 1]?.start ?? duration, palette: project.palettes.find((x) => x.id === r.paletteId) }));
  }, [project.looks, project.sections, project.palettes, duration]);

  const boxRef = useRef<HTMLDivElement>(null);
  const miniBase = useRef<HTMLCanvasElement>(null);
  const miniTop = useRef<HTMLCanvasElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const hoverX = useRef<number | null>(null);
  const gesture = useRef<Gesture>({ kind: 'idle' });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const theme = document.documentElement.dataset.theme;

  useLayoutEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(([e]) => useStore.getState().setViewWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = () => base.current?.clientHeight ?? 240;
  const bands = () => {
    const h = H();
    return {
      sections: { y: RULER, h: SECTIONS },
      wave: { y: RULER + SECTIONS, h: h - RULER - SECTIONS - markersH - ENERGY - PAL - stemsH },
      stems: { y: h - markersH - ENERGY - PAL - stemsH, h: stemsH },
      markers: { y: h - markersH - ENERGY - PAL, h: markersH },
      energy: { y: h - ENERGY - PAL, h: ENERGY },
      palettes: { y: h - PAL, h: PAL },
    };
  };
  const bandAt = (y: number): Band => {
    const b = bands();
    if (y < RULER) return 'ruler';
    if (y < b.wave.y) return 'sections';
    if (y < b.stems.y) return 'wave';
    if (y < b.markers.y) return 'stems';
    if (y < b.energy.y) return 'markers';
    if (y < b.palettes.y) return 'energy';
    return 'palettes';
  };

  const rowBand = (i: number) => {
    const b = bands().markers;
    const h = rowsRef.current.length === 1 ? b.h : ROW;
    return { y: b.y + i * h, h };
  };
  const rowAt = (y: number) => Math.max(0, Math.min(rowsRef.current.length - 1, Math.floor((y - bands().markers.y) / (rowsRef.current.length === 1 ? markersH : ROW))));
  const rowOf = (m: Marker) => {
    const i = rowsRef.current.findIndex((r) => r.markers.includes(m));
    return i < 0 ? 0 : i;
  };

  // Static layer.
  useEffect(() => {
    const h = H();
    const b = bands();
    const ctx = prepare(base.current!, width, h);
    drawRuler(ctx, view, width, RULER, duration);
    drawSections(ctx, project.sections, names, view, width, b.sections, { y: b.wave.y, h: b.wave.h + stemsH + markersH });
    ctx.fillStyle = css('--line');
    ctx.fillRect(0, b.wave.y + b.wave.h / 2, width, 1);
    ctx.fillRect(0, b.markers.y, width, 1);
    if (project.audio.stems.length && !gains.mix) ctx.globalAlpha = 0.45;
    drawWave(ctx, song.peaks, view, width, b.wave.y + 4, b.wave.h - 8, css('--wave'));
    ctx.globalAlpha = 1;
    const a = project.analysis;
    if (a?.beats.length) drawGrid(ctx, a.beats, a.downbeats ?? [], project.downbeatOffset, view, width, b.wave);
    stems.forEach((st, i) => {
      const y = b.stems.y + i * STEM;
      ctx.fillStyle = css('--line');
      ctx.globalAlpha = 0.6;
      ctx.fillRect(0, y, width, 1);
      const on = !!gains[st.id];
      if (on) {
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = st.color;
        ctx.fillRect(0, y + 1, width, STEM - 1);
      }
      ctx.globalAlpha = on ? 0.95 : 0.22;
      drawWave(ctx, song.stemPeaks![st.id]!, view, width, y + 2, STEM - 3, st.color);
      ctx.globalAlpha = 1;
      drawRowLabel(ctx, `${st.label}${on ? '' : ' (off)'}`, on ? st.color : css('--muted'), { y, h: STEM });
    });
    ctx.fillStyle = css('--line');
    ctx.fillRect(0, b.energy.y, width, 1);
    if (a?.energy.values.length) drawEnergy(ctx, a.energy, view, width, b.energy);
    drawIntensity(ctx, project.sections, (x) => effectiveLook(project.sections, x), view, width, b.energy, selected?.kind === 'section' ? selected.id : undefined);
    ctx.fillStyle = css('--line');
    ctx.fillRect(0, b.palettes.y, width, 1);
    drawPaletteLane(ctx, lookRegions, view, width, b.palettes);
    // The full mix's on/off tag, when there are stems to switch to.
    if (project.audio.stems.length) {
      const on = !!gains.mix;
      ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.textBaseline = 'middle';
      const label = on ? 'Full mix: on' : 'Full mix: off';
      const tw = ctx.measureText(label).width + 18;
      ctx.fillStyle = css('--panel');
      ctx.globalAlpha = 0.85;
      ctx.fillRect(2, b.wave.y + 2, tw, 16);
      ctx.globalAlpha = 1;
      ctx.fillStyle = on ? css('--wave') : css('--muted');
      ctx.fillRect(6, b.wave.y + 7, 6, 6);
      ctx.fillText(label, 15, b.wave.y + 10);
    }
    rows.forEach((r, i) => {
      const rb = rowBand(i);
      if (i > 0) {
        ctx.fillStyle = css('--line');
        ctx.globalAlpha = 0.5;
        ctx.fillRect(0, rb.y, width, 1);
        ctx.globalAlpha = 1;
      }
      drawMarkers(ctx, r.markers, view, width, rb, { y: b.wave.y, h: b.wave.h }, layerMap);
      const active = (r.layer?.id ?? null) === activeLayer;
      if (rows.length > 1 && active) {
        ctx.globalAlpha = 0.09;
        ctx.fillStyle = r.layer?.color ?? css('--text');
        ctx.fillRect(0, rb.y + 1, width, rb.h - 1);
        ctx.globalAlpha = 1;
        ctx.fillStyle = r.layer?.color ?? css('--muted');
        ctx.fillRect(0, rb.y + 1, 3, rb.h - 1);
      }
      if (rows.length > 1) drawRowLabel(ctx, `${active ? '● ' : ''}${r.layer?.name ?? 'Markers'}`, r.layer?.color ?? css('--muted'), rb);
    });
    ctx.fillStyle = css('--muted');
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'middle';
    if (!project.sections.length) ctx.fillText('Sections: press Split (S) at the start of each part', 8, b.sections.y + b.sections.h / 2);
    if (!project.markers.length) ctx.fillText('Markers: tap Mark (M) on hits while it plays', 8, b.markers.y + b.markers.h / 2);
    if (!project.sections.length) ctx.fillText(a?.energy.values.length ? 'Intensity: add sections, then drag here to set each one' : 'Intensity and energy', 8, b.energy.y + b.energy.h / 2);
  }, [song, project.sections, rows, layerMap, project.analysis, project.downbeatOffset, names, view, width, theme, duration, markersH, stems, stemsH, gains, lookRegions, activeLayer, selected, project.audio.stems.length]);

  useEffect(() => {
    const ctx = prepare(miniBase.current!, width, MINI);
    const k = width / duration;
    for (const s of project.sections) {
      ctx.globalAlpha = s.accepted ? 0.35 : 0.15;
      ctx.fillStyle = s.color;
      ctx.fillRect(s.start * k, 0, (s.end - s.start) * k, MINI);
    }
    ctx.globalAlpha = 1;
    drawWave(ctx, song.peaks, { start: 0, pxPerSec: k }, width, 2, MINI - 4, css('--wave-dim'));
    for (const m of rows.flatMap((r) => r.markers)) {
      ctx.fillStyle = markerColor(m, layerMap);
      ctx.fillRect(Math.round(m.time * k), MINI - 6, 1, 6);
    }
  }, [song, project.sections, rows, layerMap, width, theme, duration]);

  // Moving layer.
  useFrame(
    (t) => {
      useStore.getState().tick(t);
      const v = useStore.getState().view;
      const h = H();
      const b = bands();
      const ctx = prepare(top.current!, width, h);
      if (selection) {
        const a = timeToX(v, selection.start);
        const z = timeToX(v, selection.end);
        ctx.fillStyle = loopOn ? css('--sel-loop') : css('--sel');
        ctx.fillRect(a, b.wave.y, z - a, b.wave.h);
        ctx.fillStyle = css('--accent');
        ctx.fillRect(a, 0, 1.5, h);
        ctx.fillRect(z - 1.5, 0, 1.5, h);
      }
      if (selected?.kind === 'section') {
        const s = project.sections.find((x) => x.id === selected.id);
        if (s) {
          const a = timeToX(v, s.start);
          const z = timeToX(v, s.end);
          ctx.strokeStyle = css('--text');
          ctx.lineWidth = 2;
          ctx.strokeRect(a + 1, b.sections.y + 1, z - a - 2, b.sections.h - 2);
          // Grips on movable edges.
          ctx.fillStyle = css('--text');
          if (s.start > 0) ctx.fillRect(a - 3, b.sections.y + 6, 6, b.sections.h - 12);
          if (s.end < duration) ctx.fillRect(z - 3, b.sections.y + 6, 6, b.sections.h - 12);
        }
      } else if (selected?.kind === 'marker') {
        const m = project.markers.find((x) => x.id === selected.id);
        if (m) {
          const x = timeToX(v, m.time);
          const rb = rowBand(rowOf(m));
          ctx.strokeStyle = css('--text');
          ctx.lineWidth = 2;
          if (m.kind === 'fx' && m.duration) ctx.strokeRect(x - 2, rb.y + 1, timeToX(v, m.time + m.duration) - x + 4, rb.h - 2);
          else ctx.strokeRect(x - 6, rb.y + 1, 20, rb.h - 2);
          ctx.fillStyle = markerColor(m, layerMap);
          ctx.fillRect(x - 1, b.wave.y, 2, b.wave.h);
        }
      }
      if (selected?.kind === 'look') {
        const r = lookRegions.find((x) => x.id === selected.id);
        if (r) {
          const a = timeToX(v, r.start);
          const z = timeToX(v, r.end);
          ctx.strokeStyle = css('--text');
          ctx.lineWidth = 2;
          ctx.strokeRect(a + 1, b.palettes.y + 1, z - a - 2, b.palettes.h - 2);
        }
      }
      if (hoverX.current !== null) {
        ctx.fillStyle = css('--muted');
        ctx.fillRect(hoverX.current, RULER, 1, h - RULER);
        const label = formatTime(xToTime(v, hoverX.current), 2);
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(label).width + 8;
        const lx = Math.min(hoverX.current + 4, width - tw);
        ctx.fillStyle = css('--panel-2');
        ctx.fillRect(lx, b.wave.y + 2, tw, 16);
        ctx.fillStyle = css('--text');
        ctx.textBaseline = 'middle';
        ctx.fillText(label, lx + 4, b.wave.y + 10);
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
    [width, selection, loopOn, theme, view, song, selected, project.sections, project.markers, rows, layerMap, markersH, lookRegions, stemsH],
  );

  useEffect(() => {
    const el = top.current!;
    const onWheel = (e: WheelEvent) => {
      const s = useStore.getState();
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        s.setView(zoomAt(s.view, Math.exp(-e.deltaY * 0.01), e.offsetX, s.viewWidth, duration), true);
      } else {
        const dx = e.shiftKey ? e.deltaY : e.deltaX;
        if (Math.abs(dx) < Math.abs(e.deltaY) && !e.shiftKey) return;
        e.preventDefault();
        s.setView({ ...s.view, start: s.view.start + dx / s.view.pxPerSec }, true);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [duration]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = top.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const timeAt = (x: number) => Math.max(0, Math.min(duration, xToTime(useStore.getState().view, x)));

  /** Boundary under x, as the id of the section to its left. Touch only grabs edges of the selected section. */
  function edgeAt(p: Project, x: number, touch: boolean): string | null {
    const v = useStore.getState().view;
    const tol = touch ? 18 : 6;
    const sel = useStore.getState().selected;
    const secs = p.sections;
    let best: string | null = null;
    let bestD = tol;
    for (let i = 0; i < secs.length - 1; i++) {
      const left = secs[i]!;
      const right = secs[i + 1]!;
      if (touch && !(sel?.kind === 'section' && (sel.id === left.id || sel.id === right.id))) continue;
      const d = Math.abs(timeToX(v, left.end) - x);
      if (d <= bestD) {
        bestD = d;
        best = left.id;
      }
    }
    return best;
  }

  /** The part of an effect span under x: its end grip or its body (a body drag moves the whole span). */
  function spanAt(x: number, y: number, touch: boolean): { id: string; part: 'end' | 'body' } | null {
    const v = useStore.getState().view;
    const tol = touch ? 14 : 6;
    for (const m of rowsRef.current[rowAt(y)]?.markers ?? []) {
      if (m.kind !== 'fx' || !m.duration) continue;
      const x0 = timeToX(v, m.time);
      const x1 = timeToX(v, m.time + m.duration);
      if (Math.abs(x - x1) <= tol && x1 - x0 > tol) return { id: m.id, part: 'end' };
    }
    for (const m of rowsRef.current[rowAt(y)]?.markers ?? []) {
      if (m.kind !== 'fx' || !m.duration) continue;
      if (x >= timeToX(v, m.time) - 4 && x <= timeToX(v, m.time + m.duration)) return { id: m.id, part: 'body' };
    }
    return null;
  }

  function markerAt(x: number, y: number, touch: boolean): string | null {
    const v = useStore.getState().view;
    const tol = touch ? 16 : 8;
    let best: string | null = null;
    let bestD = tol;
    for (const m of rowsRef.current[rowAt(y)]?.markers ?? []) {
      const d = Math.abs(timeToX(v, m.time) + 3 - x); // the flag sits just right of the line
      if (d <= bestD) {
        bestD = d;
        best = m.id;
      }
    }
    return best;
  }

  function pending(x: number, y: number, onTap: () => void, longPress?: () => void): Gesture {
    const timer = longPress ? window.setTimeout(longPress, 450) : 0;
    return { kind: 'pending', x, y, timer, onTap };
  }

  function applyIntensity(g: Extract<Gesture, { kind: 'intensity' }>, y: number) {
    const s = useStore.getState();
    const band = bands().energy;
    const v = levelAt(y, band);
    const clamp5 = (n: number) => Math.max(0, Math.min(100, Math.round(n / 5) * 5));
    const patch =
      g.which === 'start' ? { intensity: v, intensityEnd: g.b0 }
      : g.which === 'end' ? { intensity: g.a0, intensityEnd: v }
      : (() => {
          const d = v - levelAt(g.y0, band);
          return { intensity: clamp5(g.a0 + d), intensityEnd: clamp5(g.b0 + d) };
        })();
    s.edit((p) => setLook(p, [g.id], patch), g.key);
  }

  function onDown(e: React.PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { x, y } = local(e);
    pointers.current.set(e.pointerId, { x, y });
    const g = gesture.current;
    if (g.kind === 'pending') clearTimeout(g.timer);
    const s = useStore.getState();
    const p = s.project!;
    const touch = e.pointerType !== 'mouse';
    const gid = ++gestureSeq;

    if (pointers.current.size === 2) {
      const [a, b] = two(pointers.current);
      gesture.current = { kind: 'pinch', d0: Math.max(10, Math.abs(a.x - b.x)), mid0: (a.x + b.x) / 2, view0: s.view };
      return;
    }

    const band = bandAt(y);
    if (band === 'sections') {
      const edge = edgeAt(p, x, touch);
      if (edge) {
        gesture.current = { kind: 'edge', leftId: edge, key: `edge${gid}` };
        return;
      }
      const sec = sectionAt(p.sections, timeAt(x));
      gesture.current = pending(x, y, () => s.select(sec ? { kind: 'section', id: sec.id } : null));
      return;
    }
    if (band === 'stems') {
      const st = stemsRef.current[Math.floor((y - bands().stems.y) / STEM)];
      gesture.current = pending(x, y, () => st && s.toggleTrack(st.id));
      return;
    }
    if (band === 'wave' && p.audio.stems.length && x < 110 && y < bands().wave.y + 20) {
      gesture.current = pending(x, y, () => s.toggleTrack('mix'));
      return;
    }
    if (band === 'palettes') {
      const v = s.view;
      const lane = looksOf(p);
      const tol = touch ? 16 : 6;
      const edge = lane.find((r) => r.start > 0 && Math.abs(timeToX(v, r.start) - x) <= tol);
      if (edge && (!touch || (s.selected?.kind === 'look' && s.selected.id === edge.id))) {
        gesture.current = { kind: 'lookEdge', id: edge.id, key: `lookEdge${gid}` };
        return;
      }
      const t = timeAt(x);
      let hit = lane[0]!;
      for (const r of lane) if (r.start <= t) hit = r;
      gesture.current = pending(x, y, () => s.select({ kind: 'look', id: hit.id }));
      return;
    }
    if (band === 'energy') {
      const sec = sectionAt(p.sections, timeAt(x));
      if (!sec) return void (gesture.current = { kind: 'idle' });
      const isSel = s.selected?.kind === 'section' && s.selected.id === sec.id;
      // Touch: tap selects a section, then drag up and down on it. Mouse: drag straight away.
      if (touch && !isSel) {
        gesture.current = pending(x, y, () => s.select({ kind: 'section', id: sec.id }));
        return;
      }
      s.select({ kind: 'section', id: sec.id });
      // Near the start: the start point. Near the end: the end point. In between: the whole line.
      const v = s.view;
      const x0 = timeToX(v, sec.start);
      const x1 = timeToX(v, sec.end);
      const reach = Math.min(Math.max(14, (x1 - x0) * 0.3), (x1 - x0) / 2);
      const which = x - x0 <= reach ? 'start' : x1 - x <= reach ? 'end' : 'both';
      const l = effectiveLook(p.sections, sec);
      const g: Gesture = { kind: 'intensity', id: sec.id, key: `intensity${gid}`, which, a0: l.intensity, b0: l.intensityEnd, y0: y };
      gesture.current = g;
      if (which !== 'both') applyIntensity(g, y);
      return;
    }
    if (band === 'markers') {
      const span = markerAt(x, y, touch) ? null : spanAt(x, y, touch);
      const spanSel = span && s.selected?.kind === 'marker' && s.selected.id === span.id;
      if (span && (!touch || spanSel)) {
        if (span.part === 'end') gesture.current = { kind: 'spanEnd', id: span.id, key: `spanEnd${gid}` };
        else {
          const m = p.markers.find((q) => q.id === span.id)!;
          gesture.current = { kind: 'marker', id: span.id, x0: x, t0: m.time, moved: false, key: `marker${gid}` };
        }
        return;
      }
      if (span) {
        gesture.current = pending(x, y, () => s.select({ kind: 'marker', id: span.id }));
        return;
      }
      const id = markerAt(x, y, touch);
      const isSel = id && s.selected?.kind === 'marker' && s.selected.id === id;
      if (id && (!touch || isSel)) {
        const m = p.markers.find((q) => q.id === id)!;
        gesture.current = { kind: 'marker', id, x0: x, t0: m.time, moved: false, key: `marker${gid}` };
        return;
      }
      // A tap on an empty spot in a row also makes that row's layer the one Mark adds to.
      const row = rowsRef.current[rowAt(y)];
      gesture.current = pending(x, y, () => {
        if (id) s.select({ kind: 'marker', id });
        else {
          s.select(null);
          s.seek(timeAt(x));
        }
        if (row && rowsRef.current.length > 1) s.setActiveLayer(row.layer?.id ?? null);
      });
      return;
    }
    // Ruler and waveform.
    if (touch) {
      gesture.current = pending(
        x,
        y,
        () => s.seek(timeAt(x)),
        () => {
          gesture.current = { kind: 'select', anchor: s.snapT(timeAt(x), 'edge') };
          navigator.vibrate?.(10);
        },
      );
    } else if (e.shiftKey) {
      gesture.current = { kind: 'select', anchor: s.snapT(timeAt(x), 'edge', e.altKey) };
    } else {
      gesture.current = { kind: 'scrub' };
      s.seek(timeAt(x));
    }
  }

  function onMove(e: React.PointerEvent) {
    const { x, y } = local(e);
    const s = useStore.getState();
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      hoverX.current = bandAt(y) === 'wave' ? x : null;
      const p = s.project!;
      const el = top.current!;
      const band = bandAt(y);
      el.style.cursor =
        band === 'sections' && edgeAt(p, x, false) ? 'ew-resize'
        : band === 'markers' && markerAt(x, y, false) ? 'grab'
        : band === 'markers' && spanAt(x, y, false)?.part === 'end' ? 'ew-resize'
        : band === 'markers' && spanAt(x, y, false) ? 'grab'
        : band === 'energy' ? (sectionAt(p.sections, timeAt(x)) ? 'ns-resize' : 'default')
        : band === 'palettes' && looksOf(p).some((r) => r.start > 0 && Math.abs(timeToX(s.view, r.start) - x) <= 6) ? 'ew-resize'
        : band === 'palettes' || band === 'stems' ? 'pointer'
        : band === 'sections' || band === 'markers' ? 'pointer'
        : 'text';
      requestFrame();
      return;
    }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x, y });
    const g = gesture.current;
    switch (g.kind) {
      case 'pending':
        if (Math.hypot(x - g.x, y - g.y) > 8) {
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
        const t = s.snapT(timeAt(x), 'edge', e.altKey);
        s.setSelection({ start: Math.min(g.anchor, t), end: Math.max(g.anchor, t) });
        requestFrame();
        break;
      }
      case 'intensity':
        applyIntensity(g, y);
        break;
      case 'lookEdge':
        s.edit((p) => moveLookStart(p, g.id, s.snapT(timeAt(x), 'edge', e.altKey)), g.key);
        break;
      case 'edge':
        s.edit((p) => moveBoundary(p, g.leftId, s.snapT(timeAt(x), 'edge', e.altKey)), g.key);
        break;
      case 'marker': {
        if (!g.moved && Math.abs(x - g.x0) < 3) break;
        g.moved = true;
        const raw = Math.max(0, Math.min(duration, g.t0 + (x - g.x0) / s.view.pxPerSec));
        const t = s.snapT(raw, 'marker', e.altKey);
        s.edit((p) => updateMarker(p, g.id, { time: t }), g.key);
        break;
      }
      case 'spanEnd': {
        const m = s.project!.markers.find((q) => q.id === g.id);
        if (!m) break;
        const t = s.snapT(timeAt(x), 'marker', e.altKey);
        s.edit((p) => updateMarker(p, g.id, { duration: Math.max(0.1, t - m.time) }), g.key);
        break;
      }
      case 'pinch': {
        const [a, b] = two(pointers.current);
        const d = Math.max(10, Math.abs(a.x - b.x));
        const mid = (a.x + b.x) / 2;
        const z = zoomAt(g.view0, d / g.d0, g.mid0, s.viewWidth, duration);
        s.setView(clampView({ ...z, start: z.start - (mid - g.mid0) / z.pxPerSec }, s.viewWidth, duration), true);
        break;
      }
    }
  }

  function onUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const s = useStore.getState();
    if (g.kind === 'pending') {
      clearTimeout(g.timer);
      if (e.type === 'pointerup') g.onTap();
    } else if (g.kind === 'marker') {
      s.select({ kind: 'marker', id: g.id });
      s.endGesture();
    } else if (g.kind === 'spanEnd') {
      s.select({ kind: 'marker', id: g.id });
      s.endGesture();
    } else if (g.kind === 'lookEdge') {
      s.select({ kind: 'look', id: g.id });
      s.endGesture();
    } else if (g.kind === 'edge' || g.kind === 'intensity') {
      s.endGesture();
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
      <div className="stage" style={{ height: `calc(var(--stage-h) + ${markersH - MARKERS + stemsH + PAL}px)` }} aria-label="Timeline: sections, waveform, stems, markers, intensity and palettes">
        <canvas ref={base} />
        <canvas
          ref={top}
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
