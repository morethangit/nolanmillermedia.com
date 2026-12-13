import { useMemo } from 'react';
import { formatTime } from './audio/clock';
import { linkSection, mergeWithNext, rootOf, setLabel, updateMarker, updateSection } from './model/ops';
import { KIND_COLORS, KIND_NAMES, LABEL_COLORS, SHORT_NAMES, sectionNames } from './model/project';
import { MARKER_KINDS, SECTION_LABELS, type Marker, type Project, type Section } from './model/types';
import { AnalysisPanel } from './AnalysisPanel';
import { needsBackup, useStore } from './store';

export function Inspector(props: { onBackup: () => void; onTapTempo: () => void }) {
  const project = useStore((s) => s.project)!;
  const selected = useStore((s) => s.selected);
  const sec = selected?.kind === 'section' ? project.sections.find((s) => s.id === selected.id) : undefined;
  const mk = selected?.kind === 'marker' ? project.markers.find((m) => m.id === selected.id) : undefined;
  return (
    <aside className="inspector" aria-label="Inspector">
      {sec ? <SectionPanel project={project} s={sec} /> : mk ? <MarkerPanel m={mk} /> : <SongPanel project={project} onBackup={props.onBackup} onTapTempo={props.onTapTempo} />}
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
      <button className="btn ghost" onClick={() => select(null)} aria-label="Close inspector">
        ✕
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
  const look = linkedRoot ?? s;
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
      <label className="field">
        <span className="label">
          Intensity <strong>{look.intensity}</strong>
          {linkedRoot && <span className="muted small"> · from {names.get(linkedRoot.id)}</span>}
        </span>
        <input
          type="range"
          min={0}
          max={100}
          value={look.intensity}
          disabled={!!linkedRoot}
          onChange={(e) => edit((p) => updateSection(p, s.id, { intensity: Number(e.target.value) }), `int${s.id}`)}
          onPointerUp={st.endGesture}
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

function MarkerPanel({ m }: { m: Marker }) {
  const edit = useStore((x) => x.edit);
  const st = useStore.getState();
  const nudge = (dt: number) => edit((p) => updateMarker(p, m.id, { time: Math.max(0, m.time + dt) }), `nudge${m.id}`);
  const color = m.color || KIND_COLORS[m.kind];
  return (
    <div className="panel">
      <Head title={m.label || KIND_NAMES[m.kind]} sub={formatTime(m.time, 2)} color={color} />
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
          className="input"
          value={m.label}
          placeholder="e.g. Snare hit, Blinders, Key change"
          onChange={(e) => edit((p) => updateMarker(p, m.id, { label: e.target.value }), `label${m.id}`)}
          onBlur={st.endGesture}
        />
      </label>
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
      <label className="field">
        <span className="label">Title</span>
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
      <div className={`backup ${nudge ? 'nudge' : ''}`}>
        <div>
          <strong>Backup</strong>
          <div className="small" data-testid="last-backup">
            {lastBackupAt ? `Last backup ${new Date(lastBackupAt).toLocaleString()}` : 'Never backed up'}
          </div>
          {nudge && <div className="small">Browsers can clear storage. Save a backup to Files or a drive.</div>}
        </div>
        <button className={`btn ${nudge ? 'primary' : ''}`} onClick={onBackup}>
          Back up…
        </button>
      </div>
      <p className="muted small">
        Tip: tap a section in the top lane or a marker flag in the lane under the waveform to edit it. Close it (✕) to
        come back here.
      </p>
    </div>
  );
}
