import { SCHEMA, type MarkerKind, type Project, type Section, type SectionLabel } from './types';
import type { AssetRef } from '../storage/assets';

export const uid = (): string =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Default colour per section type, in the spirit of rekordbox's phrase colours. */
export const LABEL_COLORS: Record<SectionLabel, string> = {
  intro: '#4f7cff',
  verse: '#2bb5a0',
  pre: '#e8c547',
  chorus: '#ff4f6d',
  post: '#ff8a3d',
  bridge: '#9b6bff',
  build: '#ffb02e',
  drop: '#ff2e63',
  breakdown: '#6b7a99',
  instrumental: '#43c46b',
  tag: '#2ec5e8',
  outro: '#3a5bd9',
  custom: '#8c8c9c',
};

export const LABEL_NAMES: Record<SectionLabel, string> = {
  intro: 'Intro', verse: 'Verse', pre: 'Pre-chorus', chorus: 'Chorus', post: 'Post-chorus', bridge: 'Bridge',
  build: 'Build', drop: 'Drop', breakdown: 'Breakdown', instrumental: 'Instrumental', tag: 'Tag', outro: 'Outro',
  custom: 'Section',
};

export const SHORT_NAMES: Record<SectionLabel, string> = {
  ...LABEL_NAMES, pre: 'Pre', post: 'Post', instrumental: 'Inst', custom: 'Custom',
};

export const KIND_COLORS: Record<MarkerKind, string> = {
  hit: '#ff4fa3',
  change: '#ffd166',
  cue: '#3fb8ff',
  idea: '#3ddc97',
};

export const KIND_NAMES: Record<MarkerKind, string> = { hit: 'Hit', change: 'Look change', cue: 'Cue', idea: 'Idea' };

export function titleFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled song';
}

export function newProject(mix: AssetRef): Project {
  const now = new Date().toISOString();
  return {
    schema: SCHEMA,
    id: uid(),
    title: titleFromFile(mix.name),
    createdAt: now,
    updatedAt: now,
    timeSignature: [4, 4],
    downbeatOffset: 0,
    audio: { mix, stems: [] },
    sections: [],
    markers: [],
    layers: [],
    palettes: [],
    themes: [],
  };
}

export function newSection(label: SectionLabel, start: number, end: number): Section {
  return { id: uid(), label, start, end, color: LABEL_COLORS[label], themeIds: [], intensity: 50, accepted: true };
}

/** "Verse 2", or the user's own name. Numbers count sections of the same label in time order. */
export function sectionNames(sections: Section[]): Map<string, string> {
  const counts = new Map<SectionLabel, number>();
  const totals = new Map<SectionLabel, number>();
  for (const s of sections) totals.set(s.label, (totals.get(s.label) ?? 0) + 1);
  const out = new Map<string, string>();
  for (const s of sections) {
    const n = (counts.get(s.label) ?? 0) + 1;
    counts.set(s.label, n);
    const base = LABEL_NAMES[s.label];
    const auto = !s.accepted && s.label === 'custom' && s.group ? `Part ${s.group}` : (totals.get(s.label) ?? 0) > 1 ? `${base} ${n}` : base;
    out.set(s.id, s.name?.trim() || auto);
  }
  return out;
}

export class NewerSchemaError extends Error {}

/**
 * Bring any saved project up to the current schema. Refuses files from a newer app version
 * rather than silently dropping data it doesn't understand.
 */
export function migrate(raw: unknown): Project {
  if (!raw || typeof raw !== 'object') throw new Error('Not a CueSketch project file.');
  const p = raw as Record<string, unknown>;
  const schema = typeof p.schema === 'number' ? p.schema : NaN;
  if (!Number.isInteger(schema) || schema < 1) throw new Error('Not a CueSketch project file (no schema version).');
  if (schema > SCHEMA)
    throw new NewerSchemaError(
      `This project was saved by a newer version of CueSketch (format ${schema}; this app reads up to ${SCHEMA}). Update the app and try again.`,
    );
  // Future: `if (schema === 1) p = v1to2(p)` …
  if (typeof p.id !== 'string' || !Array.isArray(p.sections) || !Array.isArray(p.markers))
    throw new Error('This project file is damaged (missing id, sections or markers).');
  const proj = p as unknown as Project;
  return {
    ...proj,
    title: proj.title || 'Untitled song',
    timeSignature: proj.timeSignature ?? [4, 4],
    downbeatOffset: proj.downbeatOffset ?? 0,
    audio: { ...proj.audio, stems: proj.audio?.stems ?? [] },
    palettes: proj.palettes ?? [],
    themes: proj.themes ?? [],
    layers: proj.layers ?? [],
    sections: proj.sections.map((s) => ({
      ...s,
      themeIds: s.themeIds ?? [],
      intensity: s.intensity ?? 50,
      accepted: s.accepted ?? true,
    })),
  };
}
