import { useRef, useState } from 'react';
import { addLayer, deleteLayer, moveLayer, updateLayer } from './model/ops';
import { KIND_NAMES } from './model/project';
import { MARKER_KINDS, type MarkerKind } from './model/types';
import { Sheet } from './Sheet';
import { useStore } from './store';

/** Marker layers: one row per recurring sound or cue. Pick the one Mark adds to, and add, edit or hide layers. */
export function LayersSheet(props: { open: boolean; onClose: () => void }) {
  const project = useStore((s) => s.project);
  const active = useStore((s) => s.activeLayer);
  const st = useStore.getState();
  const [name, setName] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  if (!project) return null;
  const count = (id: string | null) => project.markers.filter((m) => (id ? m.layerId === id : !m.layerId || !project.layers.some((l) => l.id === m.layerId))).length;

  const add = () => {
    const n = name.trim();
    if (!n) return;
    let id = '';
    st.edit((p) => {
      const r = addLayer(p, { name: n });
      id = r.id;
      return r.project;
    });
    st.setActiveLayer(id);
    setName('');
    nameRef.current?.focus();
  };

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Marker layers">
      <p className="muted small">
        Give each recurring sound or cue its own layer (“Snare”, “Blinders”, “Vocal in”) to see every time it happens on one row.
        Mark adds to the layer you pick here. Shift+1–9 switches layers, Shift+0 goes back to Markers.
      </p>
      <div className="layers" role="radiogroup" aria-label="Layer that Mark adds to">
        <div className={`layer-row ${active === null ? 'on' : ''}`}>
          <button role="radio" aria-checked={active === null} className="layer-pick" onClick={() => st.setActiveLayer(null)}>
            <span className="layer-dot" style={{ background: 'var(--muted)' }} />
            <span className="layer-name">Markers</span>
            <span className="muted small">{count(null)}</span>
          </button>
        </div>
        {project.layers.map((l, i) => (
          <div key={l.id} className={`layer-row ${active === l.id ? 'on' : ''} ${l.hidden ? 'hidden-layer' : ''}`}>
            <button role="radio" aria-checked={active === l.id} className="layer-pick" onClick={() => st.setActiveLayer(l.id)} aria-label={`Mark on ${l.name}`}>
              <span className="layer-dot" style={{ background: l.color }} />
              <span className="layer-name">
                {i < 9 && <kbd>⇧{i + 1}</kbd>} {l.name}
              </span>
              <span className="muted small">{count(l.id)}</span>
            </button>
            <div className="layer-edit">
              <input type="color" className="swatch" value={l.color} aria-label={`${l.name} colour`} onChange={(e) => st.edit((p) => updateLayer(p, l.id, { color: e.target.value }), `lcolor${l.id}`)} onBlur={st.endGesture} />
              <input className="input" value={l.name} aria-label="Layer name" onChange={(e) => st.edit((p) => updateLayer(p, l.id, { name: e.target.value }), `lname${l.id}`)} onBlur={st.endGesture} />
              <select className="input" value={l.kind} aria-label={`${l.name} marker kind`} onChange={(e) => st.edit((p) => updateLayer(p, l.id, { kind: e.target.value as MarkerKind }))}>
                {MARKER_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_NAMES[k]}
                  </option>
                ))}
              </select>
              <button className="btn small" aria-pressed={!l.hidden} onClick={() => st.edit((p) => updateLayer(p, l.id, { hidden: !l.hidden }))}>
                {l.hidden ? 'Show' : 'Hide'}
              </button>
              <button className="btn small ghost" disabled={i === 0} aria-label={`Move ${l.name} up`} onClick={() => st.edit((p) => moveLayer(p, l.id, -1))}>
                ↑
              </button>
              <button className="btn small ghost" disabled={i === project.layers.length - 1} aria-label={`Move ${l.name} down`} onClick={() => st.edit((p) => moveLayer(p, l.id, 1))}>
                ↓
              </button>
              <button
                className="btn small ghost danger"
                aria-label={`Delete ${l.name}`}
                onClick={() => {
                  const n = count(l.id);
                  if (n === 0) return st.edit((p) => deleteLayer(p, l.id, false));
                  const keep = confirm(`Delete the “${l.name}” layer?\n\nOK keeps its ${n} marker${n > 1 ? 's' : ''} (moved to Markers). Cancel leaves everything as it is.`);
                  if (keep) st.edit((p) => deleteLayer(p, l.id, false));
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input ref={nameRef} className="input grow" placeholder="New layer, e.g. Snare" value={name} onChange={(e) => setName(e.target.value)} aria-label="New layer name" />
        <button className="btn primary" disabled={!name.trim()}>
          Add layer
        </button>
      </form>
    </Sheet>
  );
}
