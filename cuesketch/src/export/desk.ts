// The programming sheets: how a song's plan becomes rows a programmer or operator can work from.
import { barBeat, beatsPerBar } from '../model/grid';
import { effectiveLook, intensityText, lookAt, looksOf, roleColor, rootOf } from '../model/ops';
import { KIND_NAMES, sectionNames } from '../model/project';
import type { ColumnId, PaletteRole, Theme, DeskMap, DeskRole, DeskSettings, Marker, MarkerKind, Palette, Project} from '../model/types';

export const ROLE_NAMES: Record<DeskRole, string> = {
  main: 'Cue in the main list',
  exec: 'Executor',
  call: 'Operator call',
  note: 'Note only',
  omit: 'Leave out',
};
export const ROLE_SHORT: Record<DeskRole, string> = { main: 'Cue', exec: 'Exec', call: 'Call', note: 'Note', omit: '' };

export const ACTIONS = ['Go', 'Flash', 'Temp', 'Toggle', 'On', 'Off', 'Go+ (step)', 'Swop', 'Fader to', 'Speed / rate', 'Call'];

export const COLUMNS: Record<ColumnId, { label: string; hint: string }> = {
  cue: { label: 'Cue', hint: 'Cue number in the main list' },
  time: { label: 'Time', hint: 'Song time, m:ss.s' },
  end: { label: 'Until', hint: 'Where an effect span ends (timecode if Time is off and Timecode is on)' },
  tc: { label: 'Timecode', hint: 'HH:MM:SS:FF from the start timecode' },
  bar: { label: 'Bar', hint: 'Bar.beat from the beat grid' },
  section: { label: 'Section', hint: 'The section it falls in' },
  event: { label: 'Event', hint: 'Section or marker name' },
  type: { label: 'Type', hint: 'Section, layer or marker type' },
  exec: { label: 'Exec', hint: 'Executor (or the main list for cues)' },
  action: { label: 'Action', hint: 'Go, Flash, Temp…' },
  fade: { label: 'Fade', hint: 'Fade time in seconds' },
  desc: { label: 'Description', hint: 'What it does, from the desk map, plus links to earlier cues' },
  palette: { label: 'Palette', hint: 'Swatches and name' },
  intensity: { label: 'Int.', hint: 'Planned intensity %' },
  themes: { label: 'Themes', hint: 'Mood and motion themes' },
  notes: { label: 'Notes', hint: 'Your notes on the section or marker' },
  check: { label: '✓', hint: 'An empty box to tick while programming' },
};

export const PRESETS: { id: string; name: string; hint: string; columns: ColumnId[] }[] = [
  { id: 'program', name: 'Programming', hint: 'Everything needed to build the cues', columns: ['cue', 'time', 'end', 'bar', 'section', 'event', 'exec', 'action', 'fade', 'palette', 'intensity', 'desc', 'notes', 'check'] },
  { id: 'operate', name: 'Operator / busking', hint: 'What to press and when', columns: ['time', 'end', 'bar', 'section', 'event', 'exec', 'action', 'desc', 'check'] },
  { id: 'timecode', name: 'Timecode', hint: 'For building a timecode show', columns: ['tc', 'end', 'cue', 'exec', 'action', 'event', 'fade'] },
];

export const DEFAULT_MAPS: Record<`kind:${MarkerKind}`, DeskMap> = {
  'kind:change': { role: 'main' },
  'kind:hit': { role: 'exec', exec: '', action: 'Go', description: '' },
  'kind:cue': { role: 'call' },
  'kind:fx': { role: 'exec', exec: '', action: 'On / Off', description: '' },
  'kind:idea': { role: 'note' },
};

export function defaultDesk(): DeskSettings {
  return {
    console: 'grandMA3',
    main: { exec: '1.201', name: '', start: 1, step: 1, fade: 2 },
    maps: { ...DEFAULT_MAPS },
    sheet: {
      columns: [...PRESETS[0]!.columns],
      parts: ['overview', 'looks', 'cues', 'execs', 'palettes'],
      paper: 'a4',
      landscape: true,
      fps: 30,
      startTc: '01:00:00:00',
      hourPerSong: true,
      songs: 'current',
      showRole: ['main', 'exec', 'call', 'note'],
    },
  };
}

/** The project's desk settings with anything missing filled in (older projects have none). */
export function deskOf(p: Pick<Project, 'desk'>): DeskSettings {
  const d = defaultDesk();
  const s = p.desk;
  if (!s) return d;
  return { console: s.console ?? d.console, main: { ...d.main, ...s.main }, maps: { ...d.maps, ...s.maps }, sheet: { ...d.sheet, ...s.sheet } };
}

export const mapKey = (m: Pick<Marker, 'kind' | 'layerId'>, p: Pick<Project, 'layers'>) =>
  m.layerId && p.layers.some((l) => l.id === m.layerId) ? `layer:${m.layerId}` : `kind:${m.kind}`;

/** The mapping for a marker: its layer's if set, else its kind's. A layer without one starts from its kind's. */
export function mapFor(desk: DeskSettings, p: Pick<Project, 'layers'>, m: Pick<Marker, 'kind' | 'layerId'> & Partial<Pick<Marker, 'desk'>>): DeskMap {
  const key = mapKey(m, p);
  const base = desk.maps[key] ?? desk.maps[`kind:${m.kind}`] ?? DEFAULT_MAPS[`kind:${m.kind}`];
  // A marker's own settings win, field by field (blank fields fall back to its layer's or type's).
  const own = (m as Pick<Marker, 'desk'>).desk;
  if (!own) return base;
  const out: DeskMap = { ...base };
  for (const [k, v] of Object.entries(own) as [keyof DeskMap, never][]) if (v !== undefined && v !== '') out[k] = v;
  return out;
}

export type Row = {
  id: string;
  t: number;
  end?: number;
  source: 'section' | 'marker';
  role: DeskRole;
  cue: string;
  exec: string;
  action: string;
  fade: number | null;
  section: string;
  event: string;
  type: string;
  desc: string;
  palette?: Palette;
  intensity: string | null; // "40%", or "40→80%" for a section that ramps
  themes: string[];
  notes: string;
  color: string;
};

const fmtNum = (n: number) => String(Math.round(n * 1000) / 1000);

/** Every row for one song, in time order. */
export function buildRows(p: Project, desk: DeskSettings): Row[] {
  const names = sectionNames(p.sections);
  const layers = new Map(p.layers.map((l) => [l.id, l]));
  const pal = (id?: string) => p.palettes.find((x) => x.id === id);
  const themeNames = (ids: string[]) => ids.map((id) => p.themes.find((t) => t.id === id)?.name).filter((x): x is string => !!x);
  const { main } = desk;

  // Section cues: start, start+step, …
  const cueOf = new Map<string, string>();
  p.sections.forEach((s, i) => cueOf.set(s.id, fmtNum(main.start + i * main.step)));

  const rows: Row[] = p.sections.map((s) => {
    const look = effectiveLook(p.sections, s);
    const root = s.linkedTo ? rootOf(p.sections, s.id) : null;
    const desc = [root && root.id !== s.id ? `Same look as cue ${cueOf.get(root.id)} (${names.get(root.id)})` : '', s.accepted ? '' : 'Suggested section, not confirmed']
      .filter(Boolean)
      .join('. ');
    return {
      id: s.id,
      t: s.start,
      end: s.end,
      source: 'section',
      role: 'main',
      cue: cueOf.get(s.id)!,
      exec: main.exec,
      action: 'Go',
      fade: s.fade ?? main.fade,
      section: names.get(s.id) ?? '',
      event: names.get(s.id) ?? '',
      type: 'Section',
      desc,
      palette: lookAt(p, s.start).palette,
      intensity: intensityText(look),
      themes: themeNames(look.themeIds),
      notes: s.note ?? '',
      color: s.color,
    };
  });

  // Point cues inside a section: 3.1, 3.2… (or after the last cue if there are no sections).
  const points = new Map<string, number>();
  const sorted = [...p.markers].sort((a, b) => a.time - b.time);
  for (const m of sorted) {
    const map = mapFor(desk, p, m);
    if (map.role === 'omit') continue;
    const sec = p.sections.find((s) => m.time >= s.start && m.time < s.end) ?? null;
    const layer = m.layerId ? layers.get(m.layerId) : undefined;
    let cue = '';
    if (map.role === 'main') {
      const base = sec ? cueOf.get(sec.id)! : fmtNum(main.start - 1 + main.step);
      const n = (points.get(base) ?? 0) + 1;
      points.set(base, n);
      cue = `${base}.${n}`;
    }
    const look = sec ? effectiveLook(p.sections, sec) : null;
    const lookHere = map.role === 'main' && sec ? lookAt(p, m.time) : null;
    rows.push({
      id: m.id,
      t: m.time,
      ...(m.duration ? { end: m.time + m.duration } : {}),
      source: 'marker',
      role: map.role,
      cue,
      exec: map.role === 'main' ? main.exec : (map.exec ?? ''),
      action: map.role === 'main' ? 'Go' : map.role === 'call' ? 'Call' : (map.action ?? ''),
      fade: map.role === 'main' || map.role === 'exec' ? (map.fade ?? (map.role === 'main' ? main.fade : null)) : null,
      section: sec ? (names.get(sec.id) ?? '') : '',
      event: m.label || layer?.name || KIND_NAMES[m.kind],
      type: layer?.name ?? KIND_NAMES[m.kind],
      desc: map.description ?? '',
      palette: pal(m.paletteId),
      intensity: lookHere && look ? `${lookHere.intensity}%` : null,
      themes: [],
      notes: m.note ?? '',
      color: layer?.color ?? m.color ?? '',
    });
  }
  // Palette-lane changes that don't land on a section start are look changes: point cues in the main list.
  for (const r of looksOf(p)) {
    if (r.start <= 0.05 || p.sections.some((s) => Math.abs(s.start - r.start) < 0.05)) continue;
    const sec = p.sections.find((s) => r.start >= s.start && r.start < s.end) ?? null;
    const base = sec ? cueOf.get(sec.id)! : fmtNum(main.start - 1 + main.step);
    const n = (points.get(base) ?? 0) + 1;
    points.set(base, n);
    const palette = pal(r.paletteId);
    rows.push({
      id: r.id,
      t: r.start,
      source: 'marker',
      role: 'main',
      cue: `${base}.${n}`,
      exec: main.exec,
      action: 'Go',
      fade: main.fade,
      section: sec ? (names.get(sec.id) ?? '') : '',
      event: palette ? `Palette: ${palette.name}` : 'Palette change',
      type: 'Palette change',
      desc: '',
      ...(palette ? { palette } : {}),
      intensity: null,
      themes: [],
      notes: '',
      color: '',
    });
  }
  rows.sort((a, b) => a.t - b.t || (a.source === 'section' ? -1 : 1));
  // Point numbers follow time order within each section.
  const seen = new Map<string, number>();
  for (const r of rows) {
    if (r.source !== 'marker' || r.role !== 'main' || !r.cue.includes('.')) continue;
    const base = r.cue.slice(0, r.cue.lastIndexOf('.'));
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    r.cue = `${base}.${n}`;
  }
  return rows;
}

/** The rows a sheet shows: only the roles chosen. */
export const visibleRows = (rows: Row[], desk: DeskSettings) => rows.filter((r) => r.source === 'section' || desk.sheet.showRole.includes(r.role));

// ---- Formatting -------------------------------------------------------------------------------------------

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** "HH:MM:SS:FF" → seconds. Bad input reads as 0. */
export function parseTc(tc: string, fps: number): number {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(tc.trim());
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / fps;
}

export function fmtTc(sec: number, fps: number): string {
  const frames = Math.round(sec * fps);
  const f = frames % fps;
  const total = Math.floor(frames / fps);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${p2(Math.floor(total / 3600))}:${p2(Math.floor(total / 60) % 60)}:${p2(total % 60)}:${p2(f)}`;
}

export const isValidTc = (tc: string) => /^(\d{1,2}):([0-5]\d):([0-5]\d)[:;](\d{2})$/.test(tc.trim());

/** Seconds at which a song's time 0 sits, for timecode. `index` is the song's place in the set (0-based). */
export function songOffset(desk: DeskSettings, index: number): number {
  return parseTc(desk.sheet.startTc, desk.sheet.fps) + (desk.sheet.hourPerSong ? index * 3600 : 0);
}

export function barText(p: Project, t: number): string {
  const a = p.analysis;
  if (!a?.beats.length) return '';
  const bb = barBeat(a.beats, p.downbeatOffset, beatsPerBar(p.timeSignature), t);
  return bb ? `${bb.bar}.${bb.beat}` : '';
}

export function paletteText(pal?: Palette): string {
  if (!pal) return '';
  return `${pal.name} (${pal.colors.map((c) => c.hex).join(' ')})`;
}

/** Plain-text value of a cell, for CSV, copying and labels. */
export function cellText(col: ColumnId, r: Row, p: Project, offset: number, fps: number, cols?: ColumnId[]): string {
  switch (col) {
    case 'cue': return r.cue;
    case 'time': return fmtTime(r.t);
    case 'end': return r.end === undefined || r.source === 'section' ? '' : cols?.includes('tc') && !cols.includes('time') ? fmtTc(offset + r.end, fps) : fmtTime(r.end);
    case 'tc': return fmtTc(offset + r.t, fps);
    case 'bar': return barText(p, r.t);
    case 'section': return r.section;
    case 'event': return r.event;
    case 'type': return r.type;
    case 'exec': return r.exec;
    case 'action': return r.action;
    case 'fade': return r.fade === null ? '' : `${fmtNum(r.fade)}`;
    case 'desc': return r.desc;
    case 'palette': return paletteText(r.palette);
    case 'intensity': return r.intensity ?? '';
    case 'themes': return r.themes.join(', ');
    case 'notes': return r.notes;
    case 'check': return '';
  }
}

const csvCell = (s: string) => (/[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** CSV of the cue sheet. With several songs, a Song column comes first. Formula-looking cells are quoted. */
export function toCsv(songs: { p: Project; index: number }[], desk: DeskSettings): string {
  const cols = desk.sheet.columns.filter((c) => c !== 'check');
  const many = songs.length > 1;
  const head = [...(many ? ['Song'] : []), ...cols.map((c) => COLUMNS[c].label)];
  const lines = [head.map(csvCell).join(',')];
  for (const { p, index } of songs) {
    const off = songOffset(desk, index);
    for (const r of visibleRows(buildRows(p, desk), desk))
      lines.push([...(many ? [p.title] : []), ...cols.map((c) => cellText(c, r, p, off, desk.sheet.fps, cols))].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** Tab-separated, for pasting into a spreadsheet. */
export function toTsv(songs: { p: Project; index: number }[], desk: DeskSettings): string {
  return toCsv(songs, desk)
    .split('\r\n')
    .map((l) => parseCsvLine(l).join('\t'))
    .join('\n');
}

function parseCsvLine(l: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i]!;
    if (q) {
      if (c === '"' && l[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') out.push(cur), (cur = '');
    else cur += c;
  }
  out.push(cur.replace(/\t/g, ' '));
  return out.map((x) => x.replace(/\t|\n/g, ' '));
}

/** Audacity label track: start, end and a label per row (tab-separated, seconds). */
export function toAudacityLabels(p: Project, desk: DeskSettings): string {
  return (
    visibleRows(buildRows(p, desk), desk)
      .map((r) => {
        const what = [r.cue && `Q${r.cue}`, r.event, r.exec && r.role === 'exec' ? `${r.exec} ${r.action}`.trim() : ''].filter(Boolean).join(' · ');
        return `${r.t.toFixed(6)}\t${(r.source === 'section' ? r.t : (r.end ?? r.t)).toFixed(6)}\t${what}`;
      })
      .join('\n') + '\n'
  );
}

/** The executor sheet: one entry per executor (and the main list), with what it does and when it fires. */
export type ExecEntry = { key: string; role: DeskRole; exec: string; name: string; action: string; fade: number | null; desc: string; color: string; times: number[]; ends: (number | undefined)[] };

export function execEntries(p: Project, desk: DeskSettings): ExecEntry[] {
  const rows = buildRows(p, desk);
  const out = new Map<string, ExecEntry>();
  const mainRows = rows.filter((r) => r.role === 'main');
  out.set('main', {
    key: 'main',
    role: 'main',
    exec: desk.main.exec,
    name: desk.main.name || p.title,
    action: 'Go',
    fade: desk.main.fade,
    desc: `Main cue list: ${mainRows.length} cue${mainRows.length === 1 ? '' : 's'} (${mainRows.filter((r) => r.source === 'section').length} sections)`,
    color: '',
    times: mainRows.map((r) => r.t),
    ends: [],
  });
  for (const m of [...p.markers].sort((a, b) => a.time - b.time)) {
    const map = mapFor(desk, p, m);
    if (map.role !== 'exec' && map.role !== 'call') continue;
    const key = mapKey(m, p);
    const layer = m.layerId ? p.layers.find((l) => l.id === m.layerId) : undefined;
    const e = out.get(key) ?? {
      key,
      role: map.role,
      exec: map.exec ?? '',
      name: layer?.name ?? KIND_NAMES[m.kind],
      action: map.role === 'call' ? 'Call' : (map.action ?? ''),
      fade: map.fade ?? null,
      desc: map.description ?? '',
      color: layer?.color ?? '',
      times: [],
      ends: [],
    };
    e.times.push(m.time);
    e.ends.push(m.duration && m.kind === 'fx' ? m.time + m.duration : undefined);
    out.set(key, e);
  }
  return [...out.values()];
}

/** Palettes used by the song, in order of first use. */
export function palettesUsed(p: Project): Palette[] {
  const seen = new Map<string, Palette>();
  const add = (id?: string) => {
    const pal = id ? p.palettes.find((x) => x.id === id) : undefined;
    if (pal && !seen.has(pal.id)) seen.set(pal.id, pal);
  };
  const events: { t: number; id?: string }[] = [
    ...looksOf(p).map((r) => ({ t: r.start, id: r.paletteId })),
    ...p.markers.map((m) => ({ t: m.time, id: m.paletteId })),
  ].sort((a, b) => a.t - b.t);
  events.forEach((e) => add(e.id));
  return [...seen.values()];
}

// ---- Looks: each section's feel and stage colours, worked out as the stage preview did ----------------------

export const STAGE_ROLES: { role: PaletteRole; name: string }[] = [
  { role: 'back', name: 'Back wash' },
  { role: 'front', name: 'Front wash' },
  { role: 'accent', name: 'Beams / accent' },
  { role: 'audience', name: 'Audience' },
];

export type SectionLook = {
  id: string;
  cue: string;
  name: string;
  start: number;
  end: number;
  intensity: number; // at the start
  intensityEnd: number; // at the end
  palette?: Palette;
  colors: Partial<Record<PaletteRole, string>>; // by stage role; audience only if the palette has one
  moods: string[];
  motion: string;
  themeNotes: string[]; // the themes' descriptions
  changes: { t: number; label: string; palette?: Palette }[]; // look changes inside the section
  linkedTo?: string;
  note: string;
};

/** Each section's look: stage colours by role, feel (moods, motion, intensity) and the look changes inside it. */
export function sectionLooks(p: Project, desk: DeskSettings): SectionLook[] {
  const names = sectionNames(p.sections);
  const rows = buildRows(p, desk);
  const cue = new Map(rows.filter((r) => r.source === 'section').map((r) => [r.id, r.cue]));
  return p.sections.map((s) => {
    const look = effectiveLook(p.sections, s);
    const pal = lookAt(p, s.start).palette;
    const themes = look.themeIds.map((id) => p.themes.find((t) => t.id === id)).filter((x): x is Theme => !!x);
    const colors: Partial<Record<PaletteRole, string>> = {};
    for (const { role } of STAGE_ROLES) {
      const c = roleColor(pal, role);
      if (c) colors[role] = c;
    }
    const root = s.linkedTo ? rootOf(p.sections, s.id) : null;
    return {
      id: s.id,
      cue: cue.get(s.id) ?? '',
      name: names.get(s.id) ?? '',
      start: s.start,
      end: s.end,
      intensity: look.intensity,
      intensityEnd: look.intensityEnd,
      ...(pal ? { palette: pal } : {}),
      colors,
      moods: themes.filter((t) => !t.motion).map((t) => t.name),
      motion: themes.find((t) => t.motion)?.name ?? '',
      themeNotes: themes.map((t) => t.description).filter((x): x is string => !!x),
      changes: [
        ...p.markers
          .filter((m) => m.kind === 'change' && m.time >= s.start && m.time < s.end)
          .map((m) => ({ t: m.time, label: m.label, ...(m.paletteId ? { palette: p.palettes.find((x) => x.id === m.paletteId) } : {}) })),
        ...looksOf(p)
          .filter((r) => r.start > s.start + 0.05 && r.start < s.end)
          .map((r) => ({ t: r.start, label: 'Palette change', ...(r.paletteId ? { palette: p.palettes.find((x) => x.id === r.paletteId) } : {}) })),
      ].sort((a, b) => a.t - b.t) as SectionLook['changes'],
      ...(root && root.id !== s.id ? { linkedTo: names.get(root.id) ?? '' } : {}),
      note: s.note ?? '',
    };
  });
}

/** A sentence or two on the song's arc, from the plan: where it starts, peaks and ends, and the most used feel. */
export function feelSummary(p: Project, desk: DeskSettings): string {
  const looks = sectionLooks(p, desk);
  if (!looks.length) return '';
  const first = looks[0]!;
  const last = looks.at(-1)!;
  const top = (l: SectionLook) => Math.max(l.intensity, l.intensityEnd);
  const bottom = (l: SectionLook) => Math.min(l.intensity, l.intensityEnd);
  const peak = looks.reduce((a, b) => (top(b) > top(a) ? b : a));
  const low = looks.reduce((a, b) => (bottom(b) < bottom(a) ? b : a));
  const count = (xs: string[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([x]) => x);
  const moods = count(looks.flatMap((l) => l.moods)).slice(0, 3);
  const motion = count(looks.map((l) => l.motion).filter(Boolean)).slice(0, 2);
  const pals = new Set(looksOf(p).map((r) => r.paletteId).filter(Boolean)).size;
  const parts = [
    `Starts at ${first.intensity}% (${first.name}), peaks at ${top(peak)}% in ${peak.name}${bottom(low) < first.intensity ? `, drops to ${bottom(low)}% in ${low.name}` : ''}, ends at ${last.intensityEnd}%.`,
    looks.some((l) => l.intensityEnd > l.intensity + 10) ? `Builds through ${looks.filter((l) => l.intensityEnd > l.intensity + 10).map((l) => l.name).join(', ')}.` : '',
    moods.length || motion.length ? `Mostly ${[...moods, ...motion].join(', ').toLowerCase()}.` : '',
    pals ? `${pals} palette${pals === 1 ? '' : 's'} across ${looks.length} sections.` : 'No palettes yet.',
  ];
  return parts.filter(Boolean).join(' ');
}
