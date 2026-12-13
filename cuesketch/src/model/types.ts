// The project document, as specified in PLAN.md ("Data model and project file").
// Times are seconds (float) from the start of the song audio.
import type { AssetRef } from '../storage/assets';

export type { AssetRef };

export const SCHEMA = 2;

export type StemKind = 'vocals' | 'drums' | 'bass' | 'keys' | 'guitar' | 'other' | 'click' | 'custom';

export type Stem = {
  id: string;
  kind: StemKind;
  label: string;
  asset: AssetRef;
  gainDb: number;
  muted: boolean;
  solo: boolean;
  color: string;
  source: 'upload' | 'in-app' | 'external';
};

export type Analysis = {
  engine: string;
  bpm: number;
  bpmConfidence: number;
  key?: string;
  beats: number[];
  downbeats?: number[];
  energy: { hopSec: number; values: number[] };
  stemEnergy?: Record<string, number[]>;
  suggestedSections?: Section[];
};

export const SECTION_LABELS = [
  'intro', 'verse', 'pre', 'chorus', 'post', 'bridge', 'build', 'drop',
  'breakdown', 'instrumental', 'tag', 'outro', 'custom',
] as const;
export type SectionLabel = (typeof SECTION_LABELS)[number];

export type Section = {
  id: string;
  label: SectionLabel;
  name?: string;
  start: number;
  end: number;
  color: string;
  paletteId?: string;
  themeIds: string[];
  intensity: number; // 0–100
  linkedTo?: string; // e.g. Chorus 2 inherits Chorus 1's look
  note?: string;
  accepted: boolean; // false = an automatic suggestion not yet confirmed
  group?: string; // analysis grouping of repeats ("A", "B"…), for suggestions
};

export const MARKER_KINDS = ['hit', 'change', 'cue', 'idea'] as const;
export type MarkerKind = (typeof MARKER_KINDS)[number];

export type Marker = {
  id: string;
  time: number;
  sectionId?: string; // the section containing `time`, kept current by normalize()
  offset?: number; // time - section.start
  kind: MarkerKind;
  label: string;
  duration?: number;
  color?: string;
  paletteId?: string;
  stemId?: string;
  layerId?: string; // a MarkerLayer; none = the general row
  note?: string;
};

/**
 * A named row of markers for one recurring sound or cue ("Snare", "Blinders", "Vocal in"), with its own colour.
 * Not in the original plan: added so a repeated cue can be marked and seen clearly every time.
 */
export type MarkerLayer = {
  id: string;
  name: string;
  color: string;
  kind: MarkerKind; // kind given to marks made on this layer
  hidden?: boolean;
};

export type PaletteRole = 'primary' | 'accent' | 'back' | 'front' | 'audience';
export type Palette = {
  id: string;
  name: string;
  source: 'manual' | 'image' | 'preset';
  colors: { hex: string; role?: PaletteRole; name?: string }[];
};

export type Theme = {
  id: string;
  name: string;
  tags: string[];
  motion?: 'still' | 'slow' | 'pulse' | 'chase' | 'strobe';
  description?: string;
};

/** One song in a project: its audio, analysis and plan. */
export type SongDoc = {
  id: string;
  title: string;
  artist?: string;
  timeSignature: [number, number];
  downbeatOffset: number;
  audio: { mix?: AssetRef; stems: Stem[] };
  analysis?: Analysis;
  sections: Section[];
  markers: Marker[];
  notes?: string;
};

/**
 * What is stored and saved: a project (a set, a show) holding one or more songs, with palettes, themes and marker
 * layers shared by all of them. Schema 2; schema-1 files held exactly one song and are migrated.
 */
export type ProjectDoc = {
  schema: 2;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  songs: SongDoc[];
  currentSongId: string;
  palettes: Palette[];
  themes: Theme[];
  layers: MarkerLayer[];
  notes?: string;
};

/**
 * The working view the editor uses: the open song's fields, plus the project's shared palettes, themes and layers.
 * `id` is the project's id; `songId` is the song's. The store merges edits back into the ProjectDoc.
 */
export type Project = Omit<SongDoc, 'id' | 'notes'> & {
  schema: 2;
  id: string;
  songId: string;
  projectTitle: string;
  createdAt: string;
  updatedAt: string;
  palettes: Palette[];
  themes: Theme[];
  layers: MarkerLayer[];
  notes?: string; // the song's notes
};
