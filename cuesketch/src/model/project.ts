import { SCHEMA, type MarkerKind, type Project, type ProjectDoc, type LookRegion, type Section, type SectionLabel, type SongDoc } from './types';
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
  fx: '#b78cff',
  idea: '#3ddc97',
};

export const KIND_NAMES: Record<MarkerKind, string> = { hit: 'Hit', change: 'Look change', cue: 'Cue', fx: 'Effect span', idea: 'Idea' };

export function titleFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled song';
}

export function newSong(mix?: AssetRef, title?: string): SongDoc {
  return {
    id: uid(),
    title: title ?? (mix ? titleFromFile(mix.name) : 'Untitled song'),
    timeSignature: [4, 4],
    downbeatOffset: 0,
    audio: { ...(mix ? { mix } : {}), stems: [] },
    sections: [],
    markers: [],
    looks: [{ id: uid(), start: 0 }],
  };
}

export function newProjectDoc(mix?: AssetRef, title?: string): ProjectDoc {
  const now = new Date().toISOString();
  const song = newSong(mix);
  return {
    schema: SCHEMA,
    id: uid(),
    title: title ?? song.title,
    createdAt: now,
    updatedAt: now,
    songs: [song],
    currentSongId: song.id,
    palettes: [],
    themes: [],
    layers: [],
  };
}

/** The editor's view of one song in a project (the current one by default). */
export function viewOf(doc: ProjectDoc, songId = doc.currentSongId): Project {
  const song = doc.songs.find((s) => s.id === songId) ?? doc.songs[0]!;
  const { id: sid, ...fields } = song;
  return {
    ...fields,
    schema: SCHEMA,
    id: doc.id,
    songId: sid,
    projectTitle: doc.title,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    palettes: doc.palettes,
    themes: doc.themes,
    layers: doc.layers,
    ...(doc.desk ? { desk: doc.desk } : {}),
  };
}

/** Write an edited view back into its project. */
export function mergeView(doc: ProjectDoc, v: Project): ProjectDoc {
  const song: SongDoc = {
    id: v.songId,
    title: v.title,
    ...(v.artist !== undefined ? { artist: v.artist } : {}),
    timeSignature: v.timeSignature,
    downbeatOffset: v.downbeatOffset,
    audio: v.audio,
    ...(v.analysis ? { analysis: v.analysis } : {}),
    sections: v.sections,
    markers: v.markers,
    ...(v.looks ? { looks: v.looks } : {}),
    ...(v.feel !== undefined ? { feel: v.feel } : {}),
    ...(v.notes !== undefined ? { notes: v.notes } : {}),
  };
  const has = doc.songs.some((s) => s.id === v.songId);
  return {
    ...doc,
    title: v.projectTitle,
    updatedAt: v.updatedAt,
    currentSongId: v.songId,
    songs: has ? doc.songs.map((s) => (s.id === v.songId ? song : s)) : [...doc.songs, song],
    palettes: v.palettes,
    themes: v.themes,
    layers: v.layers,
    ...(v.desk ? { desk: v.desk } : {}),
  };
}

/** A single-song project, viewed: handy for tests and new imports. */
export function newProject(mix: AssetRef): Project {
  return viewOf(newProjectDoc(mix));
}

/** Every audio asset a project uses. */
export function projectAssets(doc: ProjectDoc): AssetRef[] {
  return doc.songs.flatMap((s) => [s.audio.mix, ...s.audio.stems.map((x) => x.asset)]).filter((a): a is AssetRef => !!a);
}

/**
 * Palettes used to be set per section. Turn those into palette-lane stretches: one wherever the palette changes,
 * following linked repeats; one empty stretch if no section had one.
 */
export function looksFromSections(sections: Section[]): LookRegion[] {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const pal = (s: Section) => {
    let r = s;
    for (let i = 0; r.linkedTo && byId.has(r.linkedTo) && i < 20; i++) r = byId.get(r.linkedTo)!;
    return r.paletteId;
  };
  const out: LookRegion[] = [];
  for (const s of [...sections].sort((a, b) => a.start - b.start)) {
    const id = pal(s);
    if (!id) continue;
    if (out.length && out[out.length - 1]!.paletteId === id) continue;
    out.push({ id: uid(), start: out.length ? s.start : 0, paletteId: id });
  }
  return out.length ? out : [{ id: uid(), start: 0 }];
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
export function migrate(raw: unknown): ProjectDoc {
  if (!raw || typeof raw !== 'object') throw new Error('Not a CueSketch project file.');
  const p = raw as Record<string, unknown>;
  const schema = typeof p.schema === 'number' ? p.schema : NaN;
  if (!Number.isInteger(schema) || schema < 1) throw new Error('Not a CueSketch project file (no schema version).');
  if (schema > SCHEMA)
    throw new NewerSchemaError(
      `This project was saved by a newer version of CueSketch (format ${schema}; this app reads up to ${SCHEMA}). Update the app and try again.`,
    );
  if (typeof p.id !== 'string') throw new Error('This project file is damaged (no id).');
  let doc: ProjectDoc;
  if (schema === 1) {
    // One song per project: wrap it. The song keeps the project's id so links to it stay stable.
    if (!Array.isArray(p.sections) || !Array.isArray(p.markers)) throw new Error('This project file is damaged (missing sections or markers).');
    const v1 = p as Record<string, never> & { id: string; title?: string; createdAt?: string; updatedAt?: string };
    const song = {
      id: v1.id,
      title: v1.title || 'Untitled song',
      artist: v1.artist,
      timeSignature: v1.timeSignature,
      downbeatOffset: v1.downbeatOffset,
      audio: v1.audio,
      analysis: v1.analysis,
      sections: v1.sections,
      markers: v1.markers,
      notes: v1.notes,
    } as unknown as SongDoc;
    doc = {
      schema: 2,
      id: v1.id,
      title: v1.title || 'Untitled project',
      createdAt: v1.createdAt ?? new Date().toISOString(),
      updatedAt: v1.updatedAt ?? new Date().toISOString(),
      songs: [song],
      currentSongId: song.id,
      palettes: v1.palettes ?? [],
      themes: v1.themes ?? [],
      layers: v1.layers ?? [],
    };
  } else {
    if (!Array.isArray(p.songs) || !p.songs.length) throw new Error('This project file is damaged (no songs).');
    doc = p as unknown as ProjectDoc;
  }
  const songs = doc.songs.map((s) => {
    if (!Array.isArray(s.sections) || !Array.isArray(s.markers)) throw new Error('This project file is damaged (missing sections or markers).');
    return {
      ...s,
      title: s.title || 'Untitled song',
      timeSignature: s.timeSignature ?? [4, 4],
      downbeatOffset: s.downbeatOffset ?? 0,
      audio: { ...s.audio, stems: s.audio?.stems ?? [] },
      sections: s.sections.map((x) => ({ ...x, themeIds: x.themeIds ?? [], intensity: x.intensity ?? 50, accepted: x.accepted ?? true })),
      looks: Array.isArray(s.looks) && s.looks.length ? s.looks : looksFromSections(s.sections ?? []),
    } as SongDoc;
  });
  for (const s of songs) for (const k of Object.keys(s) as (keyof SongDoc)[]) if (s[k] === undefined) delete s[k];
  return {
    ...doc,
    schema: 2,
    title: doc.title || 'Untitled project',
    songs,
    currentSongId: songs.some((s) => s.id === doc.currentSongId) ? doc.currentSongId : songs[0]!.id,
    palettes: doc.palettes ?? [],
    themes: doc.themes ?? [],
    layers: doc.layers ?? [],
  };
}
