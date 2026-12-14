import { useStore } from './store';

const SPEEDS = [1, 0.9, 0.75, 0.6, 0.5];

export function Toolbar(props: { onPalettes: () => void; onExport: () => void }) {
  const s = useStore();
  return (
    <>
      <div className="toolbar" role="toolbar" aria-label="Timeline tools">
        <div className="group" aria-label="History">
          <button className="btn" onClick={s.undo} disabled={!s.past.length} aria-label="Undo" title="Undo (⌘Z)">
            ↶
          </button>
          <button className="btn" onClick={s.redo} disabled={!s.future.length} aria-label="Redo" title="Redo (⇧⌘Z)">
            ↷
          </button>
        </div>
        <div className="group" aria-label="Zoom">
          <button className="btn" onClick={() => s.zoom(1 / 1.6)} aria-label="Zoom out">
            −
          </button>
          <button className="btn" onClick={() => s.zoom(1.6)} aria-label="Zoom in">
            +
          </button>
          <button className="btn" onClick={s.fit} aria-label="Fit whole song">
            Fit
          </button>
        </div>
        <div className="group" aria-label="Loop">
          <button className="btn" onClick={() => s.setLoopPoint('start')} title="Loop start at playhead">
            A
          </button>
          <button className="btn" onClick={() => s.setLoopPoint('end')} title="Loop end at playhead">
            B
          </button>
          <button
            className={`btn ${s.loopOn ? 'on' : ''}`}
            aria-pressed={s.loopOn}
            disabled={!s.selection}
            onClick={s.toggleLoop}
            title="Loop selection (L)"
          >
            Loop
          </button>
          {s.selection && (
            <button className="btn ghost" onClick={() => s.setSelection(null)} aria-label="Clear selection">
              ✕
            </button>
          )}
        </div>
        <label className="group speed">
          <span className="muted small label">Snap</span>
          <select
            className="btn"
            value={s.snap}
            onChange={(e) => s.setSnap(e.target.value as typeof s.snap)}
            aria-label="Snap"
            title="Snap edges and markers (hold Alt to bypass)"
          >
            <option value="off">Snap off</option>
            <option value="beat">Beat</option>
            <option value="bar">Bar</option>
            <option value="section">Section edges</option>
          </select>
        </label>
        <label className="group speed">
          <span className="muted small label">Speed</span>
          <select className="btn" value={s.rate} onChange={(e) => s.setRate(Number(e.target.value))} aria-label="Playback speed">
            {SPEEDS.map((r) => (
              <option key={r} value={r}>
                {Math.round(r * 100)}%
              </option>
            ))}
          </select>
        </label>
        <div className="group">
          <button className="btn" onClick={props.onPalettes} title="Palettes (1–9 apply the song's palettes)">
            Palettes
          </button>
          <button className="btn" onClick={props.onExport} title="Cue sheets, CSV and more for programming (⌘P)">
            Export
          </button>
          <button
            className={`btn ${s.following ? 'on' : ''}`}
            aria-pressed={s.following}
            onClick={() => s.setFollowing(!s.following)}
            title="Keep the playhead in view"
          >
            Follow
          </button>
        </div>
      </div>
      <p className="hints muted small">
        {s.rate < 1 && <span className="warn-text">Slower speeds also lower the pitch. </span>}
        <span className="desktop-only">
          Space play · S split · M mark · [ ] markers · Shift-drag select · ⌘-scroll zoom · drag section edges · Alt-drag skips snap · ⌘Z undo
        </span>
        <span className="touch-only">Tap a section or marker to edit · drag to scroll · pinch to zoom · long-press to select</span>
      </p>
    </>
  );
}
