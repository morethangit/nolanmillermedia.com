import { useState } from 'react';
import { PRESET_THEMES } from '../color/presets';
import { deleteTheme, toggleTheme, upsertTheme } from '../model/ops';
import { uid } from '../model/project';
import type { Palette, Project, Theme } from '../model/types';
import { useStore } from '../store';
import { Swatches } from './Swatches';

/** Palette choice for a section or marker: current palette, quick picks, and the full sheet. */
export function PaletteField(props: { project: Project; paletteId?: string; onPick: (p: Palette | null) => void; onMore: (editId?: string) => void; note?: string }) {
  const cur = props.project.palettes.find((p) => p.id === props.paletteId);
  return (
    <div className="field">
      <span className="label">
        Palette{props.note && <span className="muted small"> · {props.note}</span>}
      </span>
      {cur ? (
        <div className="pal-current">
          <strong className="small">{cur.name}</strong>
          <Swatches pal={cur} detail />
        </div>
      ) : (
        <span className="muted small">No palette yet.</span>
      )}
      {props.project.palettes.length > 0 && (
        <div className="pal-quick" role="radiogroup" aria-label="Palettes in this song">
          {props.project.palettes.slice(0, 9).map((p, i) => (
            <button key={p.id} role="radio" aria-checked={p.id === props.paletteId} className={`pal-chip ${p.id === props.paletteId ? 'on' : ''}`} onClick={() => props.onPick(p)} title={`${p.name} (key ${i + 1})`}>
              <Swatches pal={p} height={14} />
              <span>
                <kbd>{i + 1}</kbd> {p.name}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="actions-row">
        <button className="btn small" onClick={() => props.onMore()}>
          {props.project.palettes.length ? 'More palettes…' : 'Choose a palette…'}
        </button>
        {cur && (
          <>
            <button className="btn small" onClick={() => props.onMore(cur.id)}>
              Edit colours
            </button>
            <button className="btn small ghost" onClick={() => props.onPick(null)}>
              Clear
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const MOTIONS: NonNullable<Theme['motion']>[] = ['still', 'slow', 'pulse', 'chase', 'strobe'];

/** Mood and motion tags for a section, plus your own themes. */
export function ThemeField(props: { project: Project; sectionId: string; themeIds: string[]; note?: string }) {
  const edit = useStore((s) => s.edit);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [motion, setMotion] = useState<Theme['motion'] | ''>('');
  const custom = props.project.themes.filter((t) => !t.id.startsWith('preset:'));
  const all = [...PRESET_THEMES, ...custom];
  return (
    <div className="field">
      <span className="label">
        Themes{props.note && <span className="muted small"> · {props.note}</span>}
      </span>
      <div className="chips" role="group" aria-label="Themes">
        {all.map((t) => {
          const on = props.themeIds.includes(t.id);
          return (
            <button
              key={t.id}
              aria-pressed={on}
              className={`chip theme ${on ? 'on' : ''} ${t.tags.includes('motion') || t.motion ? 'motion' : ''}`}
              title={t.description}
              onClick={() => edit((p) => toggleTheme(p, [props.sectionId], t))}
            >
              {t.name}
            </button>
          );
        })}
        <button className="chip add" onClick={() => setAdding(!adding)} aria-expanded={adding}>
          + Theme
        </button>
      </div>
      {props.themeIds
        .map((id) => props.project.themes.find((t) => t.id === id))
        .filter((t): t is Theme => !!t?.description)
        .map((t) => (
          <span key={t.id} className="muted small">
            <strong>{t.name}:</strong> {t.description}
          </span>
        ))}
      {adding && (
        <div className="theme-form">
          <input className="input" placeholder="Name, e.g. Candlelight" value={name} onChange={(e) => setName(e.target.value)} aria-label="Theme name" />
          <input className="input" placeholder="Description (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Theme description" />
          <select className="input" value={motion} onChange={(e) => setMotion(e.target.value as Theme['motion'] | '')} aria-label="Theme motion">
            <option value="">No motion</option>
            {MOTIONS.map((m) => (
              <option key={m} value={m}>
                {m[0]!.toUpperCase() + m.slice(1)}
              </option>
            ))}
          </select>
          <div className="actions-row">
            <button
              className="btn small primary"
              disabled={!name.trim()}
              onClick={() => {
                const t: Theme = { id: uid(), name: name.trim(), tags: ['custom'], ...(motion ? { motion } : {}), ...(desc.trim() ? { description: desc.trim() } : {}) };
                edit((p) => toggleTheme(upsertTheme(p, t), [props.sectionId], t));
                setName('');
                setDesc('');
                setMotion('');
                setAdding(false);
              }}
            >
              Add theme
            </button>
          </div>
          {custom.map((t) => (
            <div key={t.id} className="row">
              <span className="small">{t.name}</span>
              <button className="btn small ghost danger" onClick={() => edit((p) => deleteTheme(p, t.id))}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
