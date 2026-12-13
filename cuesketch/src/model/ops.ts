// Pure editing operations on a Project. Every function returns a new Project (or the same
// object when nothing changed), so undo can keep earlier snapshots.
//
// Sections tile the song: once any exist they cover [0, duration] without gaps or overlaps.
// Marker time is authoritative (the audio never moves); sectionId/offset are derived and kept
// current so exports can say "Chorus 1 + 3.2 s".
import { clamp } from '../audio/clock';
import { LABEL_COLORS, newSection, uid } from './project';
import type { Marker, MarkerKind, Project, Section, SectionLabel } from './types';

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

/** The palette/themes/intensity a section actually uses, following its link. */
export function effectiveLook(sections: Section[], s: Section): Pick<Section, 'paletteId' | 'themeIds' | 'intensity'> {
  const r = s.linkedTo ? rootOf(sections, s.id) : s;
  return { paletteId: r.paletteId, themeIds: r.themeIds, intensity: r.intensity };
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
