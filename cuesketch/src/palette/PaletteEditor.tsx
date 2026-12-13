import { useRef, useState } from 'react';
import { describe, extractPalette, HARMONIES, HARMONY_NAMES, harmony, normHex, type Harmony } from '../color/color';
import { uid } from '../model/project';
import type { Palette, PaletteRole } from '../model/types';
import { ColorWheel } from './ColorWheel';
import { Swatches } from './Swatches';

const ROLES: PaletteRole[] = ['back', 'front', 'accent', 'audience', 'primary'];
const ROLE_NAMES: Record<PaletteRole, string> = { back: 'Back wash', front: 'Front wash', accent: 'Accent / beams', audience: 'Audience', primary: 'Primary' };
const DEFAULT_ROLES: PaletteRole[] = ['back', 'accent', 'front', 'audience'];

export function blankPalette(): Palette {
  return { id: uid(), name: 'New palette', source: 'manual', colors: [{ hex: '#2b1b8f', role: 'back' }, { hex: '#ffa62b', role: 'accent' }, { hex: '#f4f1ff', role: 'front' }] };
}

/** Load an image file and return its pixels, scaled down. */
async function pixels(file: File): Promise<Uint8ClampedArray> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 200 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return ctx.getImageData(0, 0, w, h).data;
}

export async function paletteFromImage(file: File): Promise<Palette> {
  const cols = extractPalette(await pixels(file), 5);
  if (!cols.length) throw new Error('No colours found in that image.');
  return {
    id: uid(),
    name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'From image',
    source: 'image',
    colors: cols.map((hex, i) => ({ hex, ...(DEFAULT_ROLES[i] ? { role: DEFAULT_ROLES[i] } : {}) })),
  };
}

export function PaletteEditor(props: { initial: Palette; onSave: (p: Palette) => void; onCancel: () => void }) {
  const [pal, setPal] = useState<Palette>(() => structuredClone(props.initial));
  const [active, setActive] = useState(0);
  const [hexDraft, setHexDraft] = useState<Record<number, string>>({});
  const imgRef = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const cur = pal.colors[active] ?? pal.colors[0];

  const setColor = (i: number, patch: Partial<Palette['colors'][number]>) =>
    setPal((p) => ({ ...p, colors: p.colors.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  const applyHarmony = (kind: Harmony) => {
    const base = pal.colors[active]?.hex ?? pal.colors[0]!.hex;
    const cols = harmony(base, kind);
    setPal((p) => ({ ...p, colors: cols.map((hex, i) => ({ hex, role: p.colors[i]?.role ?? DEFAULT_ROLES[i] })) }));
    setActive(0);
  };

  return (
    <div className="pal-editor">
      <label className="field">
        <span className="label">Name</span>
        <input className="input" value={pal.name} onChange={(e) => setPal({ ...pal, name: e.target.value })} />
      </label>
      <Swatches pal={pal} detail height={44} />
      <div className="pal-colors" role="list">
        {pal.colors.map((c, i) => (
          <div key={i} role="listitem" className={`pal-color ${i === active ? 'on' : ''}`} onClick={() => setActive(i)}>
            <input type="color" className="swatch" value={c.hex} aria-label={`Colour ${i + 1}`} onChange={(e) => setColor(i, { hex: e.target.value })} />
            <input
              className="input hex"
              aria-label={`Colour ${i + 1} hex`}
              value={hexDraft[i] ?? c.hex}
              onChange={(e) => {
                setHexDraft({ ...hexDraft, [i]: e.target.value });
                const h = normHex(e.target.value);
                if (h) setColor(i, { hex: h });
              }}
              onBlur={() => setHexDraft({})}
            />
            <select className="input" aria-label={`Colour ${i + 1} role`} value={c.role ?? ''} onChange={(e) => setColor(i, { role: (e.target.value || undefined) as PaletteRole | undefined })}>
              <option value="">No role</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAMES[r]}
                </option>
              ))}
            </select>
            <input className="input" aria-label={`Colour ${i + 1} name`} placeholder={describe(c.hex)} value={c.name ?? ''} onChange={(e) => setColor(i, { name: e.target.value || undefined })} />
            <button
              className="btn small ghost"
              aria-label={`Remove colour ${i + 1}`}
              disabled={pal.colors.length <= 2}
              onClick={(e) => {
                e.stopPropagation();
                setPal({ ...pal, colors: pal.colors.filter((_, j) => j !== i) });
                setActive(0);
              }}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          className="btn small"
          disabled={pal.colors.length >= 6}
          onClick={() => {
            setPal({ ...pal, colors: [...pal.colors, { hex: harmony(cur?.hex ?? '#ffffff', 'analogous')[2]! }] });
            setActive(pal.colors.length);
          }}
        >
          + Add colour
        </button>
      </div>
      {cur && (
        <div className="pal-builder">
          <ColorWheel value={cur.hex} onChange={(hex) => setColor(active, { hex })} />
          <div className="field">
            <span className="label">Build from colour {active + 1}</span>
            <div className="actions-row">
              {HARMONIES.map((h) => (
                <button key={h} className="btn small" onClick={() => applyHarmony(h)}>
                  {HARMONY_NAMES[h]}
                </button>
              ))}
            </div>
            <button className="btn small" onClick={() => imgRef.current?.click()}>
              From an image…
            </button>
            <span className="muted small">Album art, a moodboard photo or a set render. It stays on this device.</span>
            {err && <span className="small warn-text">{err}</span>}
          </div>
        </div>
      )}
      <input
        ref={imgRef}
        type="file"
        accept="image/*"
        hidden
        data-testid="image-input"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const p = await paletteFromImage(f);
            setPal((cur) => ({ ...cur, source: 'image', name: cur.name === 'New palette' ? p.name : cur.name, colors: p.colors }));
            setActive(0);
            setErr(null);
          } catch (x) {
            setErr(x instanceof Error ? x.message : 'Could not read that image.');
          }
        }}
      />
      <div className="actions-row sticky-actions">
        <button className="btn primary" onClick={() => props.onSave({ ...pal, name: pal.name.trim() || 'Untitled palette' })}>
          Save palette
        </button>
        <button className="btn" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
