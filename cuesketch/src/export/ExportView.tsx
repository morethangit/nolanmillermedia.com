import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KIND_NAMES, viewOf } from '../model/project';
import { MARKER_KINDS, type ColumnId, type DeskMap, type DeskRole, type DeskSettings, type PartId } from '../model/types';
import { saveFile } from '../share';
import { slug } from '../storage/bundle';
import { useStore } from '../store';
import { ACTIONS, COLUMNS, DEFAULT_MAPS, PRESETS, ROLE_NAMES, deskOf, isValidTc, toAudacityLabels, toCsv, toTsv } from './desk';
import { SheetDoc, type SongRef } from './SheetDoc';
import { toMidi } from './midi';

const PARTS: { id: PartId; name: string; hint: string }[] = [
  { id: 'overview', name: 'Overview', hint: 'Intensity graph, look strip and section list' },
  { id: 'looks', name: 'Looks', hint: 'Overall feel, then each section’s stage colours and feel' },
  { id: 'cues', name: 'Cue sheet', hint: 'Every cue and marker in time order' },
  { id: 'execs', name: 'Executors', hint: 'One line per executor: what it does and when' },
  { id: 'palettes', name: 'Palette cards', hint: 'Each palette with hex values and roles' },
];
const ROLES = Object.keys(ROLE_NAMES) as DeskRole[];

/** Full-screen: set up how the plan maps to the desk, choose what goes on the sheets, and print or export them. */
export function ExportView(props: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const project = useStore((s) => s.project);
  const doc = useStore((s) => s.doc);
  const [printing, setPrinting] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);

  const desk = useMemo(() => deskOf(project ?? {}), [project]);
  const songs: SongRef[] = useMemo(() => {
    if (!project || !doc) return [];
    const list = desk.sheet.songs === 'all' ? doc.songs : doc.songs.filter((s) => s.id === project.songId);
    return list.map((sd) => {
      const p = sd.id === project.songId ? project : viewOf(doc, sd.id);
      const duration = p.audio.mix?.durationSec ?? p.sections.at(-1)?.end ?? 1;
      return { p, index: doc.songs.findIndex((x) => x.id === sd.id), duration };
    });
  }, [project, doc, desk.sheet.songs]);

  if (!project || !doc) return null;

  const set = (next: DeskSettings, key: string) => useStore.getState().edit((p) => ({ ...p, desk: next }), `desk:${key}`);
  const done = () => useStore.getState().endGesture();
  const setMain = (patch: Partial<DeskSettings['main']>, key: string) => set({ ...desk, main: { ...desk.main, ...patch } }, `main.${key}`);
  const setSheet = (patch: Partial<DeskSettings['sheet']>, key: string) => set({ ...desk, sheet: { ...desk.sheet, ...patch } }, `sheet.${key}`);
  const setMap = (key: string, patch: Partial<DeskMap>, field: string, base: DeskMap) => set({ ...desk, maps: { ...desk.maps, [key]: { ...base, ...patch } } }, `map.${key}.${field}`);

  const base = slug(`${doc.title}${desk.sheet.songs === 'current' && doc.songs.length > 1 ? ` ${project.title}` : ''}`);
  const csvSongs = songs.map((s) => ({ p: s.p, index: s.index }));

  async function download(file: File, what: string) {
    const r = await saveFile(file);
    setMsg(r === 'cancelled' ? '' : `${what}: ${file.name}`);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(toTsv(csvSongs, desk));
      setMsg('Copied. Paste into a spreadsheet.');
    } catch {
      setMsg("Couldn't copy here. Use CSV instead.");
    }
  }
  function print() {
    setPrinting(true);
    document.documentElement.classList.add('printing');
    const after = () => {
      document.documentElement.classList.remove('printing');
      setPrinting(false);
      removeEventListener('afterprint', after);
    };
    addEventListener('afterprint', after);
    // Let the print copy render first.
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  }

  const cols = desk.sheet.columns;
  const toggleCol = (c: ColumnId) => setSheet({ columns: cols.includes(c) ? cols.filter((x) => x !== c) : [...cols, c] }, 'columns');
  const moveCol = (c: ColumnId, d: -1 | 1) => {
    const i = cols.indexOf(c);
    const j = i + d;
    if (i < 0 || j < 0 || j >= cols.length) return;
    const next = [...cols];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setSheet({ columns: next }, 'columns');
  };
  const preset = PRESETS.find((x) => x.columns.join() === cols.join())?.id ?? 'custom';
  const tcOk = isValidTc(desk.sheet.startTc);

  const mapRows: { key: string; name: string; color?: string; base: DeskMap; own: boolean; from?: string }[] = [
    ...MARKER_KINDS.map((k) => ({ key: `kind:${k}`, name: KIND_NAMES[k], base: desk.maps[`kind:${k}`] ?? DEFAULT_MAPS[`kind:${k}`], own: true })),
    ...project.layers.map((l) => {
      const own = desk.maps[`layer:${l.id}`];
      return { key: `layer:${l.id}`, name: l.name, color: l.color, base: own ?? desk.maps[`kind:${l.kind}`] ?? DEFAULT_MAPS[`kind:${l.kind}`], own: !!own, from: KIND_NAMES[l.kind] };
    }),
  ];

  const pageCss = `@page { size: ${desk.sheet.paper === 'a4' ? 'A4' : 'letter'} ${desk.sheet.landscape ? 'landscape' : 'portrait'}; margin: 10mm; }`;

  return (
    <dialog
      ref={ref}
      className="export-view"
      aria-label="Export sheets"
      onClose={() => props.open && props.onClose()}
    >
      <style>{pageCss}</style>
      <header className="ex-head">
        <h2>Export sheets</h2>
        <div className="ex-actions">
          <button className="btn primary" onClick={print} disabled={printing}>Print / PDF</button>
          <button className="btn" onClick={() => void download(new File([toCsv(csvSongs, desk)], `${base}-cues.csv`, { type: 'text/csv' }), 'CSV')}>CSV</button>
          <button className="btn" onClick={() => void copy()}>Copy table</button>
          <button
            className="btn"
            onClick={() => void download(new File([toAudacityLabels(project, desk)], `${slug(project.title)}-labels.txt`, { type: 'text/plain' }), 'Audacity labels')}
            title="Label track for Audacity (this song)"
          >
            Audacity labels
          </button>
          <button
            className="btn"
            onClick={() => void download(new File([toMidi(project, desk) as BlobPart], `${slug(project.title)}-cues.mid`, { type: 'audio/midi' }), 'MIDI')}
            title="MIDI file with a marker per cue and a note per executor (this song), for a DAW"
          >
            MIDI
          </button>
          <button className="btn ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>
      </header>
      {msg && <p className="ex-msg" role="status">{msg}</p>}
      <div className="ex-body">
        <aside className="ex-settings" aria-label="Sheet settings">
          <details open>
            <summary>What to include</summary>
            {doc.songs.length > 1 && (
              <div className="seg" role="radiogroup" aria-label="Songs">
                <button role="radio" aria-checked={desk.sheet.songs === 'current'} onClick={() => setSheet({ songs: 'current' }, 'songs')}>This song</button>
                <button role="radio" aria-checked={desk.sheet.songs === 'all'} onClick={() => setSheet({ songs: 'all' }, 'songs')}>Whole set ({doc.songs.length})</button>
              </div>
            )}
            {PARTS.map((pt) => (
              <label key={pt.id} className="check" title={pt.hint}>
                <input className="input"
                  type="checkbox"
                  checked={desk.sheet.parts.includes(pt.id)}
                  onChange={(e) => setSheet({ parts: e.target.checked ? PARTS.map((x) => x.id).filter((x) => x === pt.id || desk.sheet.parts.includes(x)) : desk.sheet.parts.filter((x) => x !== pt.id) }, 'parts')}
                />
                <span>{pt.name} <small className="muted">{pt.hint}</small></span>
              </label>
            ))}
          </details>

          <details open>
            <summary>Desk</summary>
            <div className="ex-grid2">
              <label className="field">
                <span>Console</span>
                <input className="input" value={desk.console} onChange={(e) => set({ ...desk, console: e.target.value }, 'console')} onBlur={done} list="ex-consoles" />
              </label>
              <label className="field">
                <span>Main list executor</span>
                <input className="input" value={desk.main.exec} onChange={(e) => setMain({ exec: e.target.value }, 'exec')} onBlur={done} placeholder="1.201" />
              </label>
              <label className="field">
                <span>First cue</span>
                <input className="input" type="number" step="any" value={desk.main.start} onChange={(e) => setMain({ start: Number(e.target.value) || 0 }, 'start')} onBlur={done} />
              </label>
              <label className="field">
                <span>Cue step</span>
                <input className="input" type="number" step="any" min="0.001" value={desk.main.step} onChange={(e) => setMain({ step: Math.max(0.001, Number(e.target.value) || 1) }, 'step')} onBlur={done} />
              </label>
              <label className="field">
                <span>Default fade (s)</span>
                <input className="input" type="number" step="0.1" min="0" value={desk.main.fade} onChange={(e) => setMain({ fade: Math.max(0, Number(e.target.value) || 0) }, 'fade')} onBlur={done} />
              </label>
            </div>
            <datalist id="ex-consoles">
              {['grandMA3', 'grandMA2', 'ETC Eos', 'Avolites', 'ChamSys MagicQ', 'Hog 4', 'Onyx'].map((c) => <option key={c} value={c} />)}
            </datalist>
            <p className="muted small">Each section is a cue in the main list. A section can have its own fade in the inspector.</p>
          </details>

          <details open>
            <summary>Markers on the desk</summary>
            <p className="muted small">What each marker type and layer is on the desk. Layers start from their type's settings until you change them.</p>
            <datalist id="ex-actions">{ACTIONS.map((a) => <option key={a} value={a} />)}</datalist>
            {mapRows.map((r) => (
              <fieldset key={r.key} className="ex-map" aria-label={`${r.name} on the desk`}>
                <legend>
                  {r.color && <span className="chip-dot" style={{ background: r.color }} aria-hidden />}
                  {r.name}
                  {!r.own && r.from && <small className="muted"> · from {r.from}</small>}
                </legend>
                <label className="field">
                  <span>Is</span>
                  <select className="input" value={r.base.role} onChange={(e) => { setMap(r.key, { role: e.target.value as DeskRole }, 'role', r.base); done(); }}>
                    {ROLES.map((x) => <option key={x} value={x}>{ROLE_NAMES[x]}</option>)}
                  </select>
                </label>
                {r.base.role === 'exec' && (
                  <div className="ex-grid3">
                    <label className="field">
                      <span>Executor</span>
                      <input className="input" value={r.base.exec ?? ''} placeholder="1.101" onChange={(e) => setMap(r.key, { exec: e.target.value }, 'exec', r.base)} onBlur={done} />
                    </label>
                    <label className="field">
                      <span>Action</span>
                      <input className="input" value={r.base.action ?? ''} list="ex-actions" onChange={(e) => setMap(r.key, { action: e.target.value }, 'action', r.base)} onBlur={done} />
                    </label>
                    <label className="field">
                      <span>Fade (s)</span>
                      <input className="input" type="number" step="0.1" min="0" value={r.base.fade ?? ''} onChange={(e) => setMap(r.key, e.target.value === '' ? { fade: undefined } : { fade: Math.max(0, Number(e.target.value)) }, 'fade', r.base)} onBlur={done} />
                    </label>
                  </div>
                )}
                {r.base.role !== 'omit' && (
                  <label className="field">
                    <span>Description</span>
                    <input className="input"
                      value={r.base.description ?? ''}
                      placeholder={r.base.role === 'exec' ? 'e.g. Audience blinders, full, snap' : 'What it means'}
                      onChange={(e) => setMap(r.key, { description: e.target.value }, 'desc', r.base)}
                      onBlur={done}
                    />
                  </label>
                )}
                {r.key.startsWith('layer:') && r.own && (
                  <button
                    className="btn ghost small"
                    onClick={() => {
                      const maps = { ...desk.maps };
                      delete maps[r.key];
                      set({ ...desk, maps }, `reset.${r.key}`);
                      done();
                    }}
                  >
                    Use {r.from} settings
                  </button>
                )}
              </fieldset>
            ))}
          </details>

          <details open>
            <summary>Cue sheet columns</summary>
            <div className="seg" role="radiogroup" aria-label="Column preset">
              {PRESETS.map((x) => (
                <button key={x.id} role="radio" aria-checked={preset === x.id} title={x.hint} onClick={() => { setSheet({ columns: [...x.columns] }, 'columns'); done(); }}>
                  {x.name}
                </button>
              ))}
            </div>
            <ul className="ex-cols">
              {[...cols, ...(Object.keys(COLUMNS) as ColumnId[]).filter((c) => !cols.includes(c))].map((c) => {
                const on = cols.includes(c);
                return (
                  <li key={c} className={on ? '' : 'off'}>
                    <label className="check" title={COLUMNS[c].hint}>
                      <input type="checkbox" checked={on} onChange={() => { toggleCol(c); done(); }} />
                      <span>{COLUMNS[c].label === '✓' ? 'Tick box' : COLUMNS[c].label}</span>
                    </label>
                    {on && (
                      <span className="ex-move">
                        <button className="btn ghost small" aria-label={`Move ${COLUMNS[c].label} left`} onClick={() => { moveCol(c, -1); done(); }}>↑</button>
                        <button className="btn ghost small" aria-label={`Move ${COLUMNS[c].label} right`} onClick={() => { moveCol(c, 1); done(); }}>↓</button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="muted small">Rows for:</p>
            <div className="ex-roles">
              {(['exec', 'call', 'note'] as DeskRole[]).map((r) => (
                <label key={r} className="check">
                  <input className="input"
                    type="checkbox"
                    checked={desk.sheet.showRole.includes(r)}
                    onChange={(e) => { setSheet({ showRole: e.target.checked ? [...desk.sheet.showRole, r] : desk.sheet.showRole.filter((x) => x !== r) }, 'roles'); done(); }}
                  />
                  <span>{ROLE_NAMES[r]}s</span>
                </label>
              ))}
            </div>
          </details>

          <details>
            <summary>Timecode</summary>
            <div className="ex-grid2">
              <label className="field">
                <span>Song starts at</span>
                <input className="input" value={desk.sheet.startTc} aria-invalid={!tcOk} onChange={(e) => setSheet({ startTc: e.target.value }, 'tc')} onBlur={done} placeholder="01:00:00:00" />
              </label>
              <label className="field">
                <span>Frame rate</span>
                <select className="input" value={desk.sheet.fps} onChange={(e) => { setSheet({ fps: Number(e.target.value) as 24 | 25 | 30 }, 'fps'); done(); }}>
                  <option value={24}>24 fps</option>
                  <option value={25}>25 fps</option>
                  <option value={30}>30 fps</option>
                </select>
              </label>
            </div>
            {!tcOk && <p className="error small">Use HH:MM:SS:FF, e.g. 01:00:00:00.</p>}
            {doc.songs.length > 1 && (
              <label className="check">
                <input type="checkbox" checked={desk.sheet.hourPerSong} onChange={(e) => { setSheet({ hourPerSong: e.target.checked }, 'hour'); done(); }} />
                <span>Each song on its own hour (song 2 at 02:00:00:00…)</span>
              </label>
            )}
          </details>

          <details>
            <summary>Paper</summary>
            <div className="seg" role="radiogroup" aria-label="Paper size">
              <button role="radio" aria-checked={desk.sheet.paper === 'a4'} onClick={() => { setSheet({ paper: 'a4' }, 'paper'); done(); }}>A4</button>
              <button role="radio" aria-checked={desk.sheet.paper === 'letter'} onClick={() => { setSheet({ paper: 'letter' }, 'paper'); done(); }}>Letter</button>
            </div>
            <div className="seg" role="radiogroup" aria-label="Orientation">
              <button role="radio" aria-checked={desk.sheet.landscape} onClick={() => { setSheet({ landscape: true }, 'orient'); done(); }}>Landscape</button>
              <button role="radio" aria-checked={!desk.sheet.landscape} onClick={() => { setSheet({ landscape: false }, 'orient'); done(); }}>Portrait</button>
            </div>
          </details>
          <p className="muted small">These settings are saved with the project and shared by all its songs.</p>
        </aside>
        <main className="ex-preview" aria-label="Preview">
          <div className={`paper ${desk.sheet.landscape ? 'landscape' : 'portrait'}`} data-testid="sheet-preview">
            <SheetDoc songs={songs} desk={desk} projectTitle={doc.title} />
          </div>
        </main>
      </div>
      {printing &&
        createPortal(
          <div id="print-root">
            <SheetDoc songs={songs} desk={desk} projectTitle={doc.title} />
          </div>,
          document.body,
        )}
    </dialog>
  );
}
