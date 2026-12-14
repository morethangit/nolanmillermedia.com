import { useMemo, useState } from 'react';
import { isPreset, PRESET_PALETTES } from '../color/presets';
import { deletePalette, lookRegionAt, looksOf, replacePalette } from '../model/ops';
import { engine } from '../audio/AudioEngine';
import { uid } from '../model/project';
import type { Palette } from '../model/types';
import { Sheet } from '../Sheet';
import { useStore } from '../store';
import { blankPalette, PaletteEditor } from './PaletteEditor';
import { Swatches } from './Swatches';

type Tab = 'song' | 'presets' | 'mine';

/** Pick a palette for the selection, browse presets and your library, and build or edit palettes. */
export function PaletteSheet(props: { open: boolean; onClose: () => void; editId?: string | null }) {
  const project = useStore((s) => s.project);
  const lib = useStore((s) => s.paletteLibrary);
  const selected = useStore((s) => s.selected);
  const st = useStore.getState();
  const [tab, setTab] = useState<Tab>('song');
  const [editing, setEditing] = useState<Palette | null>(null);
  const [lastOpen, setLastOpen] = useState(false);

  // Opening with editId jumps straight to the editor for that palette.
  if (props.open !== lastOpen) {
    setLastOpen(props.open);
    if (props.open) {
      const p = props.editId ? project?.palettes.find((x) => x.id === props.editId) : undefined;
      setEditing(p ?? null);
      setTab(project?.palettes.length ? 'song' : 'presets');
    }
  }

  const target = useMemo(() => {
    if (!project) return '';
    if (selected?.kind === 'marker') return 'the selected marker';
    const lane = looksOf(project);
    const one = (id: string) => {
      const i = lane.findIndex((r) => r.id === id);
      return lane.length < 2 ? 'the whole song' : `palette stretch ${i + 1} of ${lane.length}`;
    };
    if (selected?.kind === 'look') return one(selected.id);
    return one(lookRegionAt(project, engine.time).region.id);
  }, [project, selected, st]);

  if (!project) return null;
  const songPals = project.palettes;
  const list: Palette[] = tab === 'song' ? songPals : tab === 'presets' ? PRESET_PALETTES : lib;
  const uses = (id: string) =>
    looksOf(project).filter((r) => r.paletteId === id).length + project.markers.filter((m) => m.paletteId === id).length;

  const save = (pal: Palette) => {
    const old = editing!;
    // Presets stay unchanged: editing one makes your own copy.
    const out = isPreset(old.id) ? { ...pal, id: uid(), source: 'manual' as const, name: pal.name === old.name ? `${pal.name} (mine)` : pal.name } : pal;
    if (tab === 'mine' && !project.palettes.some((x) => x.id === old.id)) void st.saveToLibrary(out);
    else st.edit((p) => replacePalette(p, old.id, out));
    setEditing(null);
    setTab(tab === 'mine' ? 'mine' : 'song');
  };

  return (
    <Sheet open={props.open} onClose={props.onClose} title={editing ? 'Edit palette' : 'Palettes'}>
      {editing ? (
        <PaletteEditor key={editing.id} initial={editing} onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <div className="pal-sheet">
          <p className="muted small">{target ? <>Tap a palette to use it for <strong>{target}</strong>.</> : 'Select a palette stretch or marker to give it a palette.'}</p>
          <div className="seg" role="tablist">
            {(
              [
                ['song', `This song (${songPals.length})`],
                ['presets', 'Presets'],
                ['mine', `My library (${lib.length})`],
              ] as const
            ).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>
          <div className="pal-list">
            {!list.length && (
              <p className="muted small">
                {tab === 'song' ? 'No palettes in this song yet. Pick a preset, or make one.' : 'Save palettes here to reuse them in other songs.'}
              </p>
            )}
            {list.map((pal, i) => (
              <div key={pal.id} className="pal-row">
                <button className="pal-use" onClick={() => target && st.applyPalette(pal)} disabled={!target} aria-label={`Use ${pal.name}`}>
                  <span className="pal-name">
                    {tab === 'song' && i < 9 && <kbd>{i + 1}</kbd>} {pal.name}
                    {tab === 'song' && <span className="muted small"> · used {uses(pal.id)}×</span>}
                  </span>
                  <Swatches pal={pal} detail />
                </button>
                <div className="actions-row">
                  <button className="btn small" onClick={() => setEditing(pal)}>
                    Edit
                  </button>
                  {tab !== 'mine' && (
                    <button className="btn small" onClick={() => void st.saveToLibrary(pal)} disabled={lib.some((x) => x.id === pal.id)}>
                      {lib.some((x) => x.id === pal.id) ? 'In library' : 'Save to library'}
                    </button>
                  )}
                  {tab === 'song' && (
                    <button
                      className="btn small danger"
                      onClick={() => (uses(pal.id) === 0 || confirm(`“${pal.name}” is used ${uses(pal.id)}×. Remove it from this song?`)) && st.edit((p) => deletePalette(p, pal.id))}
                    >
                      Remove
                    </button>
                  )}
                  {tab === 'mine' && (
                    <button className="btn small danger" onClick={() => void st.removeFromLibrary(pal.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="actions-row">
            <button className="btn primary" onClick={() => setEditing(blankPalette())}>
              New palette
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
