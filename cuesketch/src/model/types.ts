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
  analysis?: StemAnalysis;
};

/** Per-stem analysis: loudness for its lane, and onsets (with strength) for suggesting hits. */
export type StemAnalysis = { energy: { hopSec: number; values: number[] }; onsets: number[]; strengths: number[] };

/** Mixer settings for the full mix when stems are present. */
export type Channel = { gainDb: number; muted: boolean; solo: boolean };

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
  /** Legacy: palettes used to belong to sections. Moved to SongDoc.looks on load; no longer read. */
  paletteId?: string;
  themeIds: string[];
  intensity: number; // 0–100 at the section's start
  intensityEnd?: number; // 0–100 at its end; unset = same as the start (a flat level)
  linkedTo?: string; // e.g. Chorus 2 inherits Chorus 1's look
  note?: string;
  accepted: boolean; // false = an automatic suggestion not yet confirmed
  group?: string; // analysis grouping of repeats ("A", "B"…), for suggestions
  fade?: number; // seconds, for the cue sheet; the main list's default when unset
};

// 'fx' is a span (start + duration) for running effects: phasers, chases, strobes held for a stretch.
export const MARKER_KINDS = ['hit', 'change', 'cue', 'fx', 'idea'] as const;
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
  /** This marker's own desk settings, over its layer's or type's (e.g. one hit that is a Go, not a Flash). */
  desk?: Partial<DeskMap>;
};

/**
 * The palette lane: the song split into stretches, each with one palette. Contiguous: each runs from its start to the
 * next one's (the first starts at 0). A song starts with one stretch; the user splits it where the colours change.
 */
export type LookRegion = { id: string; start: number; paletteId?: string };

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

/**
 * How the plan maps onto the lighting desk, for the programming sheets. Shared by every song in a project (one rig).
 * Keys of `maps`: "kind:hit" | "kind:change" | "kind:cue" | "kind:idea" | "layer:<layer id>".
 */
export type DeskRole = 'main' | 'exec' | 'call' | 'note' | 'omit';
export type DeskMap = { role: DeskRole; exec?: string; action?: string; fade?: number; description?: string };
export type ColumnId =
  | 'cue' | 'time' | 'end' | 'tc' | 'bar' | 'section' | 'event' | 'type' | 'exec' | 'action' | 'fade'
  | 'desc' | 'palette' | 'intensity' | 'themes' | 'notes' | 'check';
export type PartId = 'overview' | 'looks' | 'cues' | 'execs' | 'palettes';
export type DeskSettings = {
  console: string; // shown on the sheets only, e.g. "grandMA3"
  main: { exec: string; name: string; start: number; step: number; fade: number };
  maps: Record<string, DeskMap>;
  sheet: {
    columns: ColumnId[];
    parts: PartId[];
    paper: 'a4' | 'letter';
    landscape: boolean;
    fps: 24 | 25 | 30;
    startTc: string; // "01:00:00:00"
    hourPerSong: boolean; // song n starts at startTc + (n-1) hours
    songs: 'current' | 'all';
    showRole: DeskRole[]; // which roles get rows in the cue sheet
  };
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
  // mixFromStems: the mix was made in the app by adding the stems together (no full mix was supplied).
  audio: { mix?: AssetRef; stems: Stem[]; mixFromStems?: boolean; mixChannel?: Channel };
  analysis?: Analysis;
  sections: Section[];
  markers: Marker[];
  looks?: LookRegion[]; // the palette lane; always set after migrate()
  feel?: string; // the song's overall feel, in words, for the looks sheet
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
  desk?: DeskSettings;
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
  desk?: DeskSettings;
  notes?: string; // the song's notes
};
