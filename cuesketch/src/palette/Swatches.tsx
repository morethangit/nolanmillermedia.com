import type { Palette } from '../model/types';
import { describe, textOn } from '../color/color';

/** A palette as a strip of colours. `detail` adds hex and name under each (never colour alone). */
export function Swatches({ pal, detail, height = 22 }: { pal: Palette; detail?: boolean; height?: number }) {
  return (
    <div className={`swatches ${detail ? 'detail' : ''}`} role="img" aria-label={`${pal.name}: ${pal.colors.map((c) => c.name || describe(c.hex)).join(', ')}`}>
      {pal.colors.map((c, i) => (
        <div key={i} className="sw" style={{ background: c.hex, color: textOn(c.hex), minHeight: height }}>
          {detail && (
            <>
              <span className="sw-name">{c.name || describe(c.hex)}</span>
              <code>{c.hex}</code>
              {c.role && <span className="sw-role">{c.role}</span>}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
