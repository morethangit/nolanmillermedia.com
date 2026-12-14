import { IntensityPanel } from './review/IntensityGraph';
import { GettingStarted } from './GettingStarted';
import { Icon } from './icons';
import { useEffect, useMemo, useRef } from 'react';
import { formatTime } from './audio/clock';
import { copyToRepeats, effectiveLook, linkSection, lookRegionAt, looksOf, mergeWithNext, repeatsOf, rootOf, sectionAt, setLabel, setLook, updateMarker, updateSection } from './model/ops';
import { ACTIONS, ROLE_NAMES, ROLE_SHORT, deskOf, mapFor } from './export/desk';
import type { DeskMap, DeskRole } from './model/types';
import { PaletteField, ThemeField } from './palette/LookFields';
import { KIND_COLORS, KIND_NAMES, LABEL_COLORS, SHORT_NAMES, sectionNames } from './model/project';
import { MARKER_KINDS, SECTION_LABELS, type Marker, type Project, type Section } from './model/types';
import { AnalysisPanel } from './AnalysisPanel';
import { needsBackup, useStore } from './store';

export function Inspector(props: { onBackup: () => void; onTapTempo: () => void; onPalettes: (editId?: string) => void; onHelp: () => void }) {
  const project = useStore((s) => s.project)!;
  const selected = useStore((s) => s.selected);
  const sec = selected?.kind === 'section' ? project.sections.find((s) => s.id === selected.id) : undefined;
  const mk = selected?.kind === 'marker' ? project.markers.find((m) => m.id === selected.id) : undefined;
  const lk = selected?.kind === 'look' ? looksOf(project).find((r) => r.id === selected.id) : undefined;
  return (
    <aside className="inspector" aria-label="Inspector">
      <IntensityPanel />
      {!sec && !mk && !lk && <GettingStarted project={project} onHelp={props.onHelp} />}
      {sec ? (
        <SectionPanel project={project} s={sec} />
      ) : mk ? (
        <MarkerPanel project={project} m={mk} onPalettes={props.onPalettes} />
      ) : lk ? (
        <LookPanel project={project} start={lk.start} onPalettes={props.onPalettes} />
      ) : (
        <SongPanel project={project} onBackup={props.onBackup} onTapTempo={props.onTapTempo} />
      )}
    </aside>
  );
}

function Head(props: { title: string; sub?: string; color?: string }) {
  const select = useStore((s) => s.select);
  return (
    <header className="insp-head">
      {props.color && <span className="chip-dot" style={{ background: props.color }} aria-hidden />}
      <div>
        <h2>{props.title}</h2>
        {props.sub && <div className="muted small">{props.sub}</div>}
      </div>
      <button className="btn ghost icon-btn" onClick={() => select(null)} aria-label="Close inspector">
        <Icon name="close" size={18} />
      </button>
    </header>
  );
}

function SectionPanel({ project, s }: { project: Project; s: Section }) {
  const edit = useStore((x) => x.edit);
  const st = useStore.getState();
  const names = useMemo(() => sectionNames(project.sections), [project.sections]);
  const idx = project.sections.findIndex((x) => x.id === s.id);
  const earlier = project.sections.slice(0, idx);
  const linkedRoot = s.linkedTo ? rootOf(project.sections, s.id) : null;
  const look = effectiveLook(project.sections, s);
  const lookId = (linkedRoot ?? s).id;
  const shared = linkedRoot ? `shared with ${names.get(linkedRoot.id)}` : undefined;
  return (
    <div className="panel">
      <Head title={names.get(s.id) ?? ''} sub={`${formatTime(s.start)} – ${formatTime(s.end)} · ${formatTime(s.end - s.start, 1)}`} color={s.color} />
      {!s.accepted && (
        <div className="suggest">
          Suggested section{s.group ? ` (group ${s.group})` : ''}. Pick a type to accept it.
          <button className="btn small primary" onClick={() => edit((p) => updateSection(p, s.id, { accepted: true }))}>
            Accept
          </button>
        </div>
      )}
      <div className="field">
        <span className="label">Type</span>
        <div className="chips" role="radiogroup" aria-label="Section type">
          {SECTION_LABELS.map((l) => (
            <button
              key={l}
              role="radio"
              aria-checked={s.label === l}
              className={`chip ${s.label === l ? 'on' : ''}`}
              style={{ '--chip': LABEL_COLORS[l] } as React.CSSProperties}
              onClick={() => edit((p) => setLabel(p, s.id, l))}
            >
              {SHORT_NAMES[l]}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="label">Name</span>
        <input
          className="input"
          value={s.name ?? ''}
          placeholder={names.get(s.id)}
          onChange={(e) => edit((p) => updateSection(p, s.id, { name: e.target.value || undefined }), `name${s.id}`)}
          onBlur={st.endGesture}
        />
      </label>
      <div className="field row">
        <label className="row">
          <span className="label">Colour</span>
          <input
            type="color"
            className="swatch"
            value={s.color}
            onChange={(e) => edit((p) => updateSection(p, s.id, { color: e.target.value }), `color${s.id}`)}
            onBlur={st.endGesture}
          />
          <code className="muted small">{s.color}</code>
        </label>
        {s.color !== LABEL_COLORS[s.label] && (
          <button className="btn small" onClick={() => edit((p) => updateSection(p, s.id, { color: LABEL_COLORS[s.label] }))}>
            Default
          </button>
        )}
      </div>
      <label className="field">
        <span className="label">Same look as</span>
        <select
          className="input"
          value={s.linkedTo ?? ''}
          onChange={(e) => edit((p) => linkSection(p, s.id, e.target.value || null))}
          disabled={!earlier.length}
        >
          <option value="">— its own look —</option>
          {earlier.map((x) => (
            <option key={x.id} value={x.id}>
              {names.get(x.id)}
            </option>
          ))}
        </select>
      </label>
      <ThemeField project={project} sectionId={s.id} themeIds={look.themeIds} note={shared} />
      <SectionPaletteRow project={project} t={s.start} />
      <div className="field">
        <span className="label">
          Intensity <strong data-testid="section-intensity">{look.intensity === look.intensityEnd ? `${look.intensity}%` : `${look.intensity} → ${look.intensityEnd}%`}</strong>
          {shared && <span className="muted small"> · {shared}</span>}
        </span>
        <div className="int-pair">
          <label className="row">
            <span className="muted small">Start</span>
            <input
              type="range"
              min={0}
              max={100}
              value={look.intensity}
              aria-label="Intensity at start"
              onChange={(e) => edit((p) => setLook(p, [s.id], { intensity: Number(e.target.value), intensityEnd: look.intensityEnd }), `int${lookId}`)}
              onPointerUp={st.endGesture}
            />
          </label>
          <label className="row">
            <span className="muted small">End</span>
            <input
              type="range"
              min={0}
              max={100}
              value={look.intensityEnd}
              aria-label="Intensity at end"
              onChange={(e) => edit((p) => setLook(p, [s.id], { intensity: look.intensity, intensityEnd: Number(e.target.value) }), `int${lookId}`)}
              onPointerUp={st.endGesture}
            />
          </label>
        </div>
      </div>
      <label className="field">
        <span className="label">
          Cue fade (s) <span className="muted small">· for the cue sheet; empty uses the default</span>
        </span>
        <input
          className="input"
          type="number"
          min={0}
          step={0.1}
          inputMode="decimal"
          value={s.fade ?? ''}
          placeholder="Default"
          onChange={(e) => edit((p) => updateSection(p, s.id, { fade: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) }), `fade${s.id}`)}
          onBlur={st.endGesture}
        />
      </label>
      <label className="field">
        <span className="label">Notes</span>
        <textarea
          className="input"
          rows={3}
          value={s.note ?? ''}
          placeholder="Ideas for this section…"
          onChange={(e) => edit((p) => updateSection(p, s.id, { note: e.target.value || undefined }), `note${s.id}`)}
          onBlur={st.endGesture}
        />
      </label>
      <div className="actions-row">
        <button className="btn" onClick={() => st.seek(s.start)}>
          Go to start
        </button>
        <button className="btn" onClick={() => st.loopRange(s.start, s.end)}>
          Loop it
        </button>
        <button
          className="btn"
          disabled={project.sections.length < 2}
          onClick={() => {
            const r = mergeWithNext(project, s.id);
            if (r.id) {
              edit(() => r.project);
              st.select({ kind: 'section', id: r.id });
            }
          }}
        >
          {idx === project.sections.length - 1 ? 'Merge with previous' : 'Merge with next'}
        </button>
        <button className="btn danger" onClick={st.deleteSelected}>
          Delete
        </button>
      </div>
    </div>
  );
}

function SectionPaletteRow({ project, t }: { project: Project; t: number }) {
  const st = useStore.getState();
  const { region } = lookRegionAt(project, t);
  const pal = project.palettes.find((x) => x.id === region.paletteId);
  return (
    <div className="field row">
      <span className="label">Palette</span>
      <span className="small">{pal ? pal.name : <span className="muted">none</span>}</span>
      <button className="btn small" onClick={() => st.select({ kind: 'look', id: region.id })} title="Palettes live in their own lane under intensity">
        Edit in palette lane
      </button>
    </div>
  );
}

function LookPanel({ project, start, onPalettes }: { project: Project; start: number; onPalettes: (editId?: string) => void }) {
  const st = useStore.getState();
  const { region, end, index } = lookRegionAt(project, start);
  const count = looksOf(project).length;
  const duration = useStore((x) => x.song?.asset.durationSec ?? 0);
  return (
    <div className="panel">
      <Head title={count > 1 ? `Palette ${index + 1} of ${count}` : 'Palette'} sub={`${formatTime(region.start)} – ${formatTime(Math.min(end, duration))}`} />
      <PaletteField project={project} paletteId={region.paletteId} onPick={(pal) => st.applyPalette(pal)} onMore={onPalettes} note={count > 1 ? 'for this stretch' : 'for the whole song'} />
      <p className="muted small">Split the lane to change palette part-way through. Drag a split line to move it.</p>
      <div className="actions-row">
        <button className="btn" onClick={() => st.splitPalette()} title="Shortcut: P">
          Split at playhead
        </button>
        <button className="btn" onClick={() => st.seek(region.start)}>
          Go to start
        </button>
        <button className="btn danger" onClick={st.deleteSelected} disabled={count < 2}>
          Remove split
        </button>
      </div>
    </div>
  );
}

const ROLE_ORDER: DeskRole[] = ['main', 'exec', 'call', 'note', 'omit'];

function DeskFields({ project, m }: { project: Project; m: Marker }) {
  const edit = useStore((x) => x.edit);
  const st = useStore.getState();
  const inherited = mapFor(deskOf(project), project, { kind: m.kind, layerId: m.layerId });
  const own = m.desk ?? {};
  const set = (patch: Partial<DeskMap>, key?: string) =>
    edit((p) => {
      const next: Partial<DeskMap> = { ...own, ...patch };
      for (const k of Object.keys(next) as (keyof DeskMap)[]) if (next[k] === undefined || next[k] === '') delete next[k];
      return updateMarker(p, m.id, { desk: Object.keys(next).length ? next : undefined });
    }, key);
  const changed = Object.keys(own).length > 0;
  return (
    <details className="field desk-fields" open={changed || undefined}>
      <summary className="label">
        On the desk <span className="muted small">· {ROLE_NAMES[own.role ?? inherited.role]}{(own.action ?? inherited.action) ? `, ${own.action ?? inherited.action}` : ''}{changed ? ' (own setting)' : ''}</span>
      </summary>
      <div className="desk-grid">
        <label>
          <span className="muted small">As</span>
          <select className="input small" aria-label="Desk role" value={own.role ?? ''} onChange={(e) => set({ role: (e.target.value || undefined) as DeskRole | undefined })}>
            <option value="">Default ({ROLE_SHORT[inherited.role] || 'Leave out'})</option>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_NAMES[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Action</span>
          <select className="input small" aria-label="Desk action" value={own.action ?? ''} onChange={(e) => set({ action: e.target.value || undefined })}>
            <option value="">Default{inherited.action ? ` (${inherited.action})` : ''}</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Exec</span>
          <input className="input small" aria-label="Desk executor" value={own.exec ?? ''} placeholder={inherited.exec || '—'} onChange={(e) => set({ exec: e.target.value }, `dexec${m.id}`)} onBlur={st.endGesture} />
        </label>
        <label>
          <span className="muted small">Fade (s)</span>
          <input
            className="input small"
            type="number"
            min={0}
            step={0.1}
            aria-label="Desk fade"
            value={own.fade ?? ''}
            placeholder={inherited.fade != null ? String(inherited.fade) : '—'}
            onChange={(e) => set({ fade: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) }, `dfade${m.id}`)}
            onBlur={st.endGesture}
          />
        </label>
        <label className="wide">
          <span className="muted small">Description</span>
          <input className="input small" aria-label="Desk description" value={own.description ?? ''} placeholder={inherited.description || 'e.g. Blinders 100%, strobe FX'} onChange={(e) => set({ description: e.target.value }, `ddesc${m.id}`)} onBlur={st.endGesture} />
        </label>
      </div>
      {changed && (
        <button className="btn small ghost" onClick={() => edit((p) => updateMarker(p, m.id, { desk: undefined }))}>
          Use layer defaults
        </button>
      )}
    </details>
  );
}

function MarkerPanel({ project, m, onPalettes }: { project: Project; m: Marker; onPalettes: (editId?: string) => void }) {
  const edit = useStore((x) => x.edit);
  const st = useStore.getState();
  const nudge = (dt: number) => edit((p) => updateMarker(p, m.id, { time: Math.max(0, m.time + dt) }), `nudge${m.id}`);
  const layer = project.layers.find((l) => l.id === m.layerId);
  const color = m.color || layer?.color || KIND_COLORS[m.kind];
  const sec = sectionAt(project.sections, m.time);
  const repeats = sec ? repeatsOf(project, sec) : [];
  const secNames = sectionNames(project.sections);
  const labelRef = useRef<HTMLInputElement>(null);
  const labelFocus = useStore((x) => x.labelFocus);
  useEffect(() => {
    const el = labelRef.current;
    if (labelFocus !== m.id || !el) return;
    useStore.setState({ labelFocus: null });
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollIntoView({ block: 'nearest' });
  }, [labelFocus, m.id]);
  return (
    <div className="panel">
      <Head title={m.label || layer?.name || KIND_NAMES[m.kind]} sub={`${formatTime(m.time, 2)}${sec ? ` · ${secNames.get(sec.id)}` : ''}`} color={color} />
      <label className="field">
        <span className="label">Layer</span>
        <select className="input" value={layer?.id ?? ''} onChange={(e) => edit((p) => updateMarker(p, m.id, { layerId: e.target.value || undefined }))}>
          <option value="">Markers (no layer)</option>
          {project.layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
              {l.hidden ? ' (hidden)' : ''}
            </option>
          ))}
        </select>
      </label>
      {repeats.length > 0 && (
        <div className="field">
          <button
            className="btn small"
            onClick={() => {
              const r = copyToRepeats(project, m.id);
              if (r.added) edit(() => r.project);
              useStore.setState({
                notice: r.added
                  ? `Added ${r.added} marker${r.added > 1 ? 's' : ''} at the same spot in ${repeats.length > 1 ? 'the other' : 'the matching'} section${repeats.length > 1 ? 's' : ''}.`
                  : 'Every repeat already has this marker (or is too short for it).',
              });
            }}
          >
            Copy to every repeat ({repeats.map((r) => secNames.get(r.id)).join(', ')})
          </button>
          <span className="muted small">Same number of beats into each section, so it lands on the same hit.</span>
        </div>
      )}
      <div className="field">
        <span className="label">Kind</span>
        <div className="chips" role="radiogroup" aria-label="Marker kind">
          {MARKER_KINDS.map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={m.kind === k}
              className={`chip ${m.kind === k ? 'on' : ''}`}
              style={{ '--chip': KIND_COLORS[k] } as React.CSSProperties}
              onClick={() => edit((p) => updateMarker(p, m.id, { kind: k }))}
            >
              {KIND_NAMES[k]}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="label">Label</span>
        <input
          ref={labelRef}
          className="input"
          value={m.label}
          onKeyDown={(e) => {
            // Enter or Esc hands the keys back to the timeline (Space plays, M marks).
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.blur();
            }
          }}
          placeholder="e.g. Snare hit, Blinders, Key change"
          onChange={(e) => edit((p) => updateMarker(p, m.id, { label: e.target.value }), `label${m.id}`)}
          onBlur={st.endGesture}
        />
      </label>
      {(m.kind === 'change' || m.kind === 'hit') && (
        <PaletteField
          project={project}
          paletteId={m.paletteId}
          onPick={(pal) => st.applyPalette(pal)}
          onMore={onPalettes}
          note={m.kind === 'change' ? 'from here to the next palette split' : 'on this hit only'}
        />
      )}
      <div className="field">
        <span className="label">Time</span>
        <div className="row">
          <button className="btn small" onClick={() => nudge(-0.1)} aria-label="Earlier by 100 ms">
            −0.1 s
          </button>
          <button className="btn small" onClick={() => nudge(-0.01)} aria-label="Earlier by 10 ms">
            −10 ms
          </button>
          <code>{formatTime(m.time, 2)}</code>
          <button className="btn small" onClick={() => nudge(0.01)} aria-label="Later by 10 ms">
            +10 ms
          </button>
          <button className="btn small" onClick={() => nudge(0.1)} aria-label="Later by 100 ms">
            +0.1 s
          </button>
        </div>
      </div>
      <div className="field row">
        <label className="row">
          <span className="label">Length</span>
          <input
            className="input num"
            type="number"
            min={0}
            step={0.1}
            inputMode="decimal"
            value={m.duration ?? ''}
            placeholder="none"
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              edit((p) => updateMarker(p, m.id, { duration: v > 0 ? v : undefined }), `dur${m.id}`);
            }}
            onBlur={st.endGesture}
          />
          <span className="muted small">s</span>
        </label>
        <label className="row">
          <span className="label">Colour</span>
          <input
            type="color"
            className="swatch"
            value={color}
            onChange={(e) => edit((p) => updateMarker(p, m.id, { color: e.target.value }), `mcolor${m.id}`)}
            onBlur={st.endGesture}
          />
        </label>
      </div>
      <DeskFields project={project} m={m} />
      <label className="field">
        <span className="label">Notes</span>
        <textarea
          className="input"
          rows={2}
          value={m.note ?? ''}
          onChange={(e) => edit((p) => updateMarker(p, m.id, { note: e.target.value || undefined }), `mnote${m.id}`)}
          onBlur={st.endGesture}
        />
      </label>
      <div className="actions-row">
        <button className="btn" onClick={() => st.seek(Math.max(0, m.time - 2))}>
          Play from 2 s before
        </button>
        <button className="btn danger" onClick={st.deleteSelected}>
          Delete
        </button>
      </div>
    </div>
  );
}

function SongPanel({ project, onBackup, onTapTempo }: { project: Project; onBackup: () => void; onTapTempo: () => void }) {
  const edit = useStore((x) => x.edit);
  const lastBackupAt = useStore((s) => s.lastBackupAt);
  const fileLink = useStore((s) => s.fileLink);
  const autoFile = useStore((s) => s.autoFile);
  const autoState = useStore((s) => s.autoFileState);
  const st = useStore.getState();
  const nudge = needsBackup(project, lastBackupAt);
  return (
    <div className="panel">
      <header className="insp-head">
        <div>
          <h2>Song</h2>
          <div className="muted small">
            {project.sections.length} sections · {project.markers.length} markers
          </div>
        </div>
      </header>
      <AnalysisPanel project={project} onTapTempo={onTapTempo} />
      <details className="song-details">
        <summary className="label">Title, artist and notes</summary>
        <div className="panel-inner">
        <label className="field">
          <span className="label">Song title</span>
          <input
            className="input"
            value={project.title}
            onChange={(e) => edit((p) => ({ ...p, title: e.target.value }), 'title')}
            onBlur={st.endGesture}
          />
        </label>
        <label className="field">
          <span className="label">Artist</span>
          <input
            className="input"
            value={project.artist ?? ''}
            onChange={(e) => edit((p) => ({ ...p, artist: e.target.value || undefined }), 'artist')}
            onBlur={st.endGesture}
          />
        </label>
        <label className="field">
          <span className="label">Overall feel</span>
          <textarea
            className="input"
            rows={2}
            value={project.feel ?? ''}
            placeholder="e.g. Starts intimate and warm, opens up to huge white beams in the last chorus"
            onChange={(e) => edit((p) => ({ ...p, feel: e.target.value || undefined }), 'feel')}
            onBlur={st.endGesture}
          />
        </label>
        <label className="field">
          <span className="label">Notes</span>
          <textarea
            className="input"
            rows={3}
            value={project.notes ?? ''}
            placeholder="Overall concept, venue, fixtures…"
            onChange={(e) => edit((p) => ({ ...p, notes: e.target.value || undefined }), 'notes')}
            onBlur={st.endGesture}
          />
        </label>
        </div>
      </details>
      <div className={`backup ${nudge ? 'nudge' : ''}`}>
        <div>
          <strong>Project file</strong>
          <div className="small" data-testid="last-backup">
            {fileLink
              ? `${fileLink.name}, saved ${new Date(fileLink.savedAt).toLocaleString()}`
              : lastBackupAt
                ? `Last saved to a file ${new Date(lastBackupAt).toLocaleString()}`
                : 'Not saved to a file yet'}
          </div>
          {fileLink && (
            <label className="row small autosave-toggle">
              <input type="checkbox" checked={autoFile} onChange={(e) => st.setAutoFile(e.target.checked)} />
              <span>
                Keep this file up to date
                <span className="muted" data-testid="autosave-state">
                  {autoState.busy ? ' · saving…' : autoState.error ? ` · couldn't save: ${autoState.error}` : ''}
                </span>
              </span>
            </label>
          )}
          {nudge && <div className="small">Changes are kept on this device as you work, but browsers can clear storage. Save to a file now and then.</div>}
        </div>
        <button className={`btn ${nudge ? 'primary' : ''}`} onClick={onBackup}>
          Save
        </button>
      </div>
    </div>
  );
}
