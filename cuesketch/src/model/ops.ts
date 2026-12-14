// Pure editing operations on a Project. Every function returns a new Project (or the same
// object when nothing changed), so undo can keep earlier snapshots.
//
// Sections tile the song: once any exist they cover [0, duration] without gaps or overlaps.
// Marker time is authoritative (the audio never moves); sectionId/offset are derived and kept
// current so exports can say "Chorus 1 + 3.2 s".
import { clamp } from '../audio/clock';
import { LABEL_COLORS, newSection, uid } from './project';
import type { LookRegion, Marker, MarkerKind, MarkerLayer, Palette, PaletteRole, Project, Section, SectionLabel, Theme } from './types';
import { looksFromSections } from './project';

export const MIN_SECTION = 0.25;

const bySart = (a: Section, b: Section) => a.start - b.start;

export function normalize(p: Project): Project {
  const sections = [...p.sections].sort(bySart);
  const markers = [...p.markers]
    .sort((a, b) => a.time - b.time)
    .map((m) => {
      const s = sectionAt(sections, m.time);
      const sectionId = s?.id;
      const offset = s ? m.time - s.start : undefined;
      return m.sectionId === sectionId && m.offset === offset ? m : { ...m, sectionId, offset };
    });
  return { ...p, sections, markers };
}

export function sectionAt(sections: Section[], t: number): Section | undefined {
  // Sorted, contiguous: the last section starting at or before t.
  let found: Section | undefined;
  for (const s of sections) {
    if (s.start <= t + 1e-9) found = s;
    else break;
  }
  return found && t <= found.end + 1e-9 ? found : undefined;
}

/** Split at t. With no sections yet, the song becomes Intro | Verse. Returns the id of the section after t. */
export function splitAt(p: Project, t: number, duration: number): { project: Project; id: string | null } {
  if (duration <= 0 || t < MIN_SECTION || t > duration - MIN_SECTION) return { project: p, id: null };
  if (p.sections.length === 0) {
    const a = newSection('intro', 0, t);
    const b = newSection('verse', t, duration);
    return { project: normalize({ ...p, sections: [a, b] }), id: b.id };
  }
  const s = sectionAt(p.sections, t);
  if (!s || t - s.start < MIN_SECTION || s.end - t < MIN_SECTION) return { project: p, id: null };
  const right: Section = { ...s, id: uid(), start: t, name: undefined, accepted: true };
  const sections = p.sections.flatMap((x) => (x.id === s.id ? [{ ...s, end: t }, right] : [x]));
  return { project: normalize({ ...p, sections }), id: right.id };
}

/** Remove a section; its time goes to the previous section (or the next, if it was first). */
export function deleteSection(p: Project, id: string): Project {
  const secs = [...p.sections].sort(bySart);
  const i = secs.findIndex((s) => s.id === id);
  if (i < 0) return p;
  if (secs.length === 1) return normalize({ ...p, sections: [] });
  const s = secs[i]!;
  if (i > 0) secs[i - 1] = { ...secs[i - 1]!, end: s.end };
  else secs[1] = { ...secs[1]!, start: s.start };
  secs.splice(i, 1);
  return normalize({ ...p, sections: unlinkFrom(secs, id) });
}

/** Merge a section with the one after it (or before it, if it's last). The surviving look is the first one's. */
export function mergeWithNext(p: Project, id: string): { project: Project; id: string | null } {
  const secs = [...p.sections].sort(bySart);
  const i = secs.findIndex((s) => s.id === id);
  if (i < 0 || secs.length < 2) return { project: p, id: null };
  const [a, b] = i < secs.length - 1 ? [i, i + 1] : [i - 1, i];
  const keep = { ...secs[a]!, end: secs[b]!.end };
  const goneId = secs[b]!.id;
  secs.splice(a, 2, keep);
  return { project: normalize({ ...p, sections: unlinkFrom(secs, goneId) }), id: keep.id };
}

/** Move the boundary between section `leftId` and the one after it. */
export function moveBoundary(p: Project, leftId: string, t: number): Project {
  const secs = [...p.sections].sort(bySart);
  const i = secs.findIndex((s) => s.id === leftId);
  if (i < 0 || i >= secs.length - 1) return p;
  const l = secs[i]!;
  const r = secs[i + 1]!;
  const at = clamp(t, l.start + MIN_SECTION, r.end - MIN_SECTION);
  if (at === l.end) return p;
  secs[i] = { ...l, end: at };
  secs[i + 1] = { ...r, start: at };
  return normalize({ ...p, sections: secs });
}

export function updateSection(p: Project, id: string, patch: Partial<Omit<Section, 'id' | 'start' | 'end'>>): Project {
  return { ...p, sections: p.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) };
}

/**
 * Change type; the colour follows unless the user had picked their own. Typing a suggestion
 * accepts it and swaps its provisional group colour for the type's colour.
 */
export function setLabel(p: Project, id: string, label: SectionLabel): Project {
  return {
    ...p,
    sections: p.sections.map((s) =>
      s.id !== id
        ? s
        : {
            ...s,
            label,
            accepted: true,
            color: !s.accepted || s.color === LABEL_COLORS[s.label] ? LABEL_COLORS[label] : s.color,
          },
    ),
  };
}

export function acceptAll(p: Project): Project {
  if (p.sections.every((s) => s.accepted)) return p;
  return { ...p, sections: p.sections.map((s) => (s.accepted ? s : { ...s, accepted: true })) };
}

/** Link `id` to an earlier section so it shares its look. Chains resolve to the root. */
export function linkSection(p: Project, id: string, to: string | null): Project {
  if (to === id) return p;
  if (to) {
    const target = p.sections.find((s) => s.id === to);
    if (!target) return p;
    // Avoid cycles: follow the target's chain.
    if (rootOf(p.sections, to).id === id) return p;
  }
  const cur = p.sections.find((s) => s.id === id);
  if (!to && cur?.linkedTo) {
    // Unlinking: start from the shared look, then it can diverge.
    const r = rootOf(p.sections, id);
    return updateSection(p, id, { linkedTo: undefined, themeIds: [...r.themeIds], intensity: r.intensity, ...(r.intensityEnd !== undefined ? { intensityEnd: r.intensityEnd } : {}) });
  }
  return updateSection(p, id, { linkedTo: to ?? undefined });
}

export function rootOf(sections: Section[], id: string): Section {
  const byId = new Map(sections.map((s) => [s.id, s]));
  let s = byId.get(id)!;
  const seen = new Set<string>();
  while (s.linkedTo && byId.has(s.linkedTo) && !seen.has(s.id)) {
    seen.add(s.id);
    s = byId.get(s.linkedTo)!;
  }
  return s;
}

/** The themes and intensity a section actually uses, following its link. `intensityEnd` is always filled in. */
export function effectiveLook(sections: Section[], s: Section): { themeIds: string[]; intensity: number; intensityEnd: number } {
  const r = s.linkedTo ? rootOf(sections, s.id) : s;
  return { themeIds: r.themeIds, intensity: r.intensity, intensityEnd: r.intensityEnd ?? r.intensity };
}

/** Planned intensity at time t: a straight line from the section's start point to its end point. */
export function intensityAt(sections: Section[], t: number): number {
  const s = sectionAt(sections, t);
  if (!s) return 0;
  const l = effectiveLook(sections, s);
  const f = s.end > s.start ? clamp((t - s.start) / (s.end - s.start), 0, 1) : 0;
  return Math.round(l.intensity + (l.intensityEnd - l.intensity) * f);
}

/** "40%" for a flat section, "40→80%" for a ramp. */
export function intensityText(l: { intensity: number; intensityEnd: number }): string {
  return l.intensity === l.intensityEnd ? `${l.intensity}%` : `${l.intensity}→${l.intensityEnd}%`;
}

// ── Palette lane ──────────────────────────────────────────────────────────

/** The song's palette stretches in time order (made from old per-section palettes if the song predates the lane). */
export function looksOf(p: Pick<Project, 'looks' | 'sections'>): LookRegion[] {
  const l = p.looks?.length ? p.looks : looksFromSections(p.sections);
  return [...l].sort((a, b) => a.start - b.start);
}

/** The stretch playing at t, with where it ends (Infinity for the last). */
export function lookRegionAt(p: Pick<Project, 'looks' | 'sections'>, t: number): { region: LookRegion; end: number; index: number } {
  const l = looksOf(p);
  let i = 0;
  for (let j = 0; j < l.length; j++) if (l[j]!.start <= t + 1e-6) i = j;
  return { region: l[i]!, end: l[i + 1]?.start ?? Infinity, index: i };
}

/** Split the stretch at t in two; the new one (from t on) keeps the same palette. */
export function splitLook(p: Project, t: number): { project: Project; id: string } {
  const l = looksOf(p);
  const { region } = lookRegionAt(p, t);
  if (l.some((r) => Math.abs(r.start - t) < MIN_SECTION) || t <= MIN_SECTION) return { project: { ...p, looks: l }, id: region.id };
  const r: LookRegion = { id: uid(), start: t, ...(region.paletteId ? { paletteId: region.paletteId } : {}) };
  return { project: { ...p, looks: [...l, r].sort((a, b) => a.start - b.start) }, id: r.id };
}

/** Remove a stretch: the one before it grows over it (the first one's neighbour takes over from 0). */
export function removeLook(p: Project, id: string): Project {
  const l = looksOf(p);
  if (l.length < 2) return p;
  const i = l.findIndex((r) => r.id === id);
  if (i < 0) return p;
  if (i === 0) {
    const rest = l.slice(1);
    rest[0] = { ...rest[0]!, start: 0 };
    return { ...p, looks: rest };
  }
  return { ...p, looks: l.filter((r) => r.id !== id) };
}

/** Move where a stretch starts, between its neighbours. The first always starts at 0. */
export function moveLookStart(p: Project, id: string, t: number): Project {
  const l = looksOf(p);
  const i = l.findIndex((r) => r.id === id);
  if (i <= 0) return p;
  const lo = l[i - 1]!.start + MIN_SECTION;
  const hi = (l[i + 1]?.start ?? Infinity) - MIN_SECTION;
  return { ...p, looks: l.map((r, j) => (j === i ? { ...r, start: clamp(t, lo, hi) } : r)) };
}

export function setLookPalette(p: Project, ids: string[], paletteId: string | undefined): Project {
  return {
    ...p,
    looks: looksOf(p).map((r) => {
      if (!ids.includes(r.id)) return r;
      const { paletteId: _old, ...rest } = r;
      return paletteId ? { ...rest, paletteId } : rest;
    }),
  };
}

function unlinkFrom(secs: Section[], goneId: string): Section[] {
  return secs.map((s) => (s.linkedTo === goneId ? { ...s, linkedTo: undefined } : s));
}

// ── Markers ─────────────────────────────────────────────────────────────

export function addMarker(p: Project, time: number, kind: MarkerKind, duration: number): { project: Project; id: string } {
  const m: Marker = { id: uid(), time: clamp(time, 0, duration), kind, label: '' };
  return { project: normalize({ ...p, markers: [...p.markers, m] }), id: m.id };
}

export function updateMarker(p: Project, id: string, patch: Partial<Omit<Marker, 'id' | 'sectionId' | 'offset'>>): Project {
  const moved = 'time' in patch;
  const next = { ...p, markers: p.markers.map((m) => (m.id === id ? { ...m, ...patch } : m)) };
  return moved ? normalize(next) : next;
}

export function deleteMarker(p: Project, id: string): Project {
  return { ...p, markers: p.markers.filter((m) => m.id !== id) };
}

/** Next marker strictly after t (+ a small epsilon so repeated presses advance). */
export function nextMarker(markers: Marker[], t: number): Marker | undefined {
  return markers.find((m) => m.time > t + 0.05);
}
export function prevMarker(markers: Marker[], t: number): Marker | undefined {
  let found: Marker | undefined;
  for (const m of markers) {
    if (m.time < t - 0.05) found = m;
    else break;
  }
  return found;
}

// ── Looks: palettes, themes, intensity ───────────────────────────────────

export type LookPatch = Partial<Pick<Section, 'themeIds' | 'intensity' | 'intensityEnd'>>;

/** Set the look of sections. A linked section edits the look it shares (its root), so all repeats follow. */
export function setLook(p: Project, ids: string[], patch: LookPatch | ((s: Section) => LookPatch)): Project {
  const roots = new Set(ids.map((id) => rootOf(p.sections, id).id));
  return { ...p, sections: p.sections.map((s) => (roots.has(s.id) ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s)) };
}

export function upsertPalette(p: Project, pal: Palette): Project {
  const i = p.palettes.findIndex((x) => x.id === pal.id);
  return { ...p, palettes: i < 0 ? [...p.palettes, pal] : p.palettes.map((x, j) => (j === i ? pal : x)) };
}

/** Add a palette (preset or from the library) if the project doesn't have it yet. */
export function ensurePalette(p: Project, pal: Palette): Project {
  return p.palettes.some((x) => x.id === pal.id) ? p : { ...p, palettes: [...p.palettes, pal] };
}

export function deletePalette(p: Project, id: string): Project {
  return {
    ...p,
    palettes: p.palettes.filter((x) => x.id !== id),
    looks: looksOf(p).map((r) => (r.paletteId === id ? { id: r.id, start: r.start } : r)),
    markers: p.markers.map((m) => (m.paletteId === id ? { ...m, paletteId: undefined } : m)),
  };
}

export function upsertTheme(p: Project, t: Theme): Project {
  const i = p.themes.findIndex((x) => x.id === t.id);
  return { ...p, themes: i < 0 ? [...p.themes, t] : p.themes.map((x, j) => (j === i ? t : x)) };
}

export function deleteTheme(p: Project, id: string): Project {
  return {
    ...p,
    themes: p.themes.filter((x) => x.id !== id),
    sections: p.sections.map((s) => (s.themeIds.includes(id) ? { ...s, themeIds: s.themeIds.filter((t) => t !== id) } : s)),
  };
}

/** Turn a theme on or off for sections (adding it to the project if it's a preset). */
export function toggleTheme(p: Project, ids: string[], t: Theme): Project {
  const q = p.themes.some((x) => x.id === t.id) ? p : { ...p, themes: [...p.themes, t] };
  const first = q.sections.find((s) => s.id === rootOf(q.sections, ids[0] ?? '').id);
  const on = !first?.themeIds.includes(t.id);
  return setLook(q, ids, (s) => ({ themeIds: on ? [...new Set([...s.themeIds, t.id])] : s.themeIds.filter((x) => x !== t.id) }));
}

export type LookNow = {
  section: Section | undefined;
  palette: Palette | undefined;
  themes: Theme[];
  intensity: number;
  /** A hit marker with a palette flashing right now. */
  flash: Palette | undefined;
};

const FLASH_SEC = 0.25;

/** What the plan says the stage looks like at time t: the section's look, overridden by change markers. */
export function lookAt(p: Project, t: number): LookNow {
  const section = sectionAt(p.sections, t);
  const look = section ? effectiveLook(p.sections, section) : { themeIds: [] as string[] };
  const lane = lookRegionAt(p, t).region;
  let paletteId = lane.paletteId;
  // The latest look-change marker with a palette inside this palette stretch wins.
  const from = lane.start;
  let best = -Infinity;
  let flash: Palette | undefined;
  for (const m of p.markers) {
    if (!m.paletteId || m.time > t) continue;
    if (m.kind === 'hit') {
      if (t - m.time <= (m.duration ?? FLASH_SEC)) flash = p.palettes.find((x) => x.id === m.paletteId);
      continue;
    }
    if (m.kind === 'change' && m.time > best && m.time >= from) {
      best = m.time;
      paletteId = m.paletteId;
    }
  }
  return {
    section,
    palette: p.palettes.find((x) => x.id === paletteId),
    themes: look.themeIds.map((id) => p.themes.find((x) => x.id === id)).filter((x): x is Theme => !!x),
    intensity: intensityAt(p.sections, t),
    flash,
  };
}

/** The colour a palette uses for a stage role, falling back sensibly. */
export function roleColor(pal: Palette | undefined, role: PaletteRole): string | undefined {
  if (!pal?.colors.length) return undefined;
  const by = (r: PaletteRole) => pal.colors.find((c) => c.role === r)?.hex;
  const order: Record<PaletteRole, PaletteRole[]> = {
    front: ['front', 'primary'],
    back: ['back', 'primary'],
    accent: ['accent', 'primary', 'back'],
    audience: ['audience'],
    primary: ['primary', 'back', 'front'],
  };
  for (const r of order[role]) {
    const h = by(r);
    if (h) return h;
  }
  const idx: Record<PaletteRole, number> = { back: 0, accent: 1, front: 2, primary: 0, audience: 3 };
  return role === 'audience' ? undefined : pal.colors[Math.min(idx[role], pal.colors.length - 1)]!.hex;
}

/** Replace a palette with an edited one under a (possibly) new id, keeping every use of it. */
export function replacePalette(p: Project, oldId: string, pal: Palette): Project {
  const has = p.palettes.some((x) => x.id === oldId);
  const palettes = has ? p.palettes.map((x) => (x.id === oldId ? pal : x)) : [...p.palettes.filter((x) => x.id !== pal.id), pal];
  if (oldId === pal.id) return { ...p, palettes };
  return {
    ...p,
    palettes: palettes.filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i),
    looks: looksOf(p).map((r) => (r.paletteId === oldId ? { ...r, paletteId: pal.id } : r)),
    markers: p.markers.map((m) => (m.paletteId === oldId ? { ...m, paletteId: pal.id } : m)),
  };
}

// ── Marker layers ───────────────────────────────────────────────────────

export const LAYER_COLORS = ['#ff4f6d', '#4fc3ff', '#ffd24f', '#7dff8a', '#c38bff', '#ff9a3d', '#4fffe0', '#ff7ad9'];

export function addLayer(p: Project, init: Partial<MarkerLayer> & { name: string }): { project: Project; id: string } {
  const used = new Set(p.layers.map((l) => l.color));
  const l: MarkerLayer = {
    id: uid(),
    color: LAYER_COLORS.find((c) => !used.has(c)) ?? LAYER_COLORS[p.layers.length % LAYER_COLORS.length]!,
    kind: 'hit',
    ...init,
  };
  return { project: { ...p, layers: [...p.layers, l] }, id: l.id };
}

export function updateLayer(p: Project, id: string, patch: Partial<MarkerLayer>): Project {
  return { ...p, layers: p.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) };
}

/** Remove a layer; its markers are deleted, or moved to the general row. */
export function deleteLayer(p: Project, id: string, withMarkers: boolean): Project {
  return {
    ...p,
    layers: p.layers.filter((l) => l.id !== id),
    markers: withMarkers ? p.markers.filter((m) => m.layerId !== id) : p.markers.map((m) => (m.layerId === id ? { ...m, layerId: undefined } : m)),
  };
}

export function moveLayer(p: Project, id: string, dir: -1 | 1): Project {
  const i = p.layers.findIndex((l) => l.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= p.layers.length) return p;
  const layers = [...p.layers];
  [layers[i], layers[j]] = [layers[j]!, layers[i]!];
  return { ...p, layers };
}

/** Markers on layers that are shown. */
export function visibleMarkers(p: Project): Marker[] {
  const hidden = new Set(p.layers.filter((l) => l.hidden).map((l) => l.id));
  return hidden.size ? p.markers.filter((m) => !m.layerId || !hidden.has(m.layerId)) : p.markers;
}

/** Sections that repeat `s`: linked to the same look, the same type (verse, chorus…), or the same analysis group. */
export function repeatsOf(p: Project, s: Section): Section[] {
  const root = rootOf(p.sections, s.id).id;
  return p.sections.filter(
    (x) =>
      x.id !== s.id &&
      (rootOf(p.sections, x.id).id === root ||
        (s.label !== 'custom' && x.label === s.label) ||
        (s.label === 'custom' && x.label === 'custom' && !!s.group && x.group === s.group)),
  );
}

/** Fractional beat index of t (linear between beats, extrapolated at the ends). */
function beatPos(beats: number[], t: number): number {
  const n = beats.length;
  let i = 0;
  while (i < n - 2 && beats[i + 1]! <= t) i++;
  const a = beats[i]!;
  const b = beats[i + 1]!;
  return i + (t - a) / (b - a);
}

function timeAtBeat(beats: number[], pos: number): number {
  const n = beats.length;
  const i = Math.max(0, Math.min(n - 2, Math.floor(pos)));
  const a = beats[i]!;
  const b = beats[i + 1]!;
  return a + (pos - i) * (b - a);
}

/**
 * Copy a marker into every repeat of its section, at the same place in the section: the same number of beats
 * after the section starts when there's a beat grid (so it follows tempo drift), otherwise the same seconds.
 * Skips repeats that already have a marker on the same layer within 60 ms, and ones too short to hold it.
 */
export function copyToRepeats(p: Project, markerId: string): { project: Project; added: number } {
  const m = p.markers.find((x) => x.id === markerId);
  const s = m && sectionAt(p.sections, m.time);
  if (!m || !s) return { project: p, added: 0 };
  const beats = p.analysis?.beats ?? [];
  const grid = beats.length >= 2;
  const rel = grid ? beatPos(beats, m.time) - beatPos(beats, s.start) : m.time - s.start;
  const out: Marker[] = [];
  for (const r of repeatsOf(p, s)) {
    const t = grid ? timeAtBeat(beats, beatPos(beats, r.start) + rel) : r.start + rel;
    if (t < r.start - 1e-6 || t >= r.end) continue;
    const clash = p.markers.some((x) => x.layerId === m.layerId && Math.abs(x.time - t) < 0.06);
    if (clash) continue;
    const { id: _id, sectionId: _s, offset: _o, time: _t, ...rest } = m;
    out.push({ ...rest, id: uid(), time: Math.round(t * 1000) / 1000 });
  }
  if (!out.length) return { project: p, added: 0 };
  return { project: normalize({ ...p, markers: [...p.markers, ...out] }), added: out.length };
}
