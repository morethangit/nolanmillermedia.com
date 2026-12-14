import { formatTime } from './audio/clock';
import { Icon } from './icons';
import { useStore } from './store';

const SPEEDS = [1, 0.9, 0.75, 0.6, 0.5];

/** Timeline tools under the timeline: history, view, loop, snap and speed. Song tools (stems, palettes, export) live in the top bar. */
export function Toolbar(props: { onHelp: () => void; onStems: () => void; onPalettes: () => void; onExport: () => void }) {
  const s = useStore();
  const song = s.song;
  return (
    <>
      <div className="toolbar" role="toolbar" aria-label="Timeline tools">
        {/* On phones the song tools move here from the top bar. */}
        <div className="group phone-only" role="group" aria-label="Song tools">
          <button className="btn icon-btn" onClick={props.onStems} aria-label="Stems">
            <Icon name="stems" />
          </button>
          <button className="btn icon-btn" onClick={props.onPalettes} aria-label="Palettes">
            <Icon name="palette" />
          </button>
          <button className="btn icon-btn" onClick={props.onExport} aria-label="Export">
            <Icon name="export" />
          </button>
        </div>
        <div className="group" role="group" aria-label="History">
          <button className="btn icon-btn" onClick={s.undo} disabled={!s.past.length} aria-label="Undo" title="Undo (⌘Z)">
            <Icon name="undo" />
          </button>
          <button className="btn icon-btn" onClick={s.redo} disabled={!s.future.length} aria-label="Redo" title="Redo (⇧⌘Z)">
            <Icon name="redo" />
          </button>
        </div>
        <div className="group" role="group" aria-label="View">
          <button className="btn icon-btn" onClick={() => s.zoom(1 / 1.6)} aria-label="Zoom out" title="Zoom out (⌘-scroll or pinch)">
            <Icon name="zoomOut" />
          </button>
          <button className="btn icon-btn" onClick={() => s.zoom(1.6)} aria-label="Zoom in" title="Zoom in">
            <Icon name="zoomIn" />
          </button>
          <button className="btn icon-btn" onClick={s.fit} aria-label="Fit whole song" title="Fit the whole song">
            <Icon name="fit" />
          </button>
          <button
            className={`btn icon-btn ${s.following ? 'on' : ''}`}
            aria-pressed={s.following}
            onClick={() => s.setFollowing(!s.following)}
            aria-label="Follow"
            title="Follow: keep the playhead in view"
          >
            <Icon name="follow" />
          </button>
        </div>
        <div className="group" role="group" aria-label="Loop">
          <button className="btn ab" onClick={() => s.setLoopPoint('start')} title="Loop start at playhead">
            A
          </button>
          <button className="btn ab" onClick={() => s.setLoopPoint('end')} title="Loop end at playhead">
            B
          </button>
          <button className={`btn ${s.loopOn ? 'on' : ''}`} aria-pressed={s.loopOn} disabled={!s.selection} onClick={s.toggleLoop} aria-label="Loop" title="Loop the selection (L)">
            <Icon name="loop" size={18} />
            <span className="lbl">Loop</span>
          </button>
          {s.selection && (
            <button className="btn ghost icon-btn" onClick={() => s.setSelection(null)} aria-label="Clear selection" title="Clear the selection">
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
        <div className="group" role="group" aria-label="Grid and tempo">
          <select
            className="btn select"
            value={s.snap}
            onChange={(e) => s.setSnap(e.target.value as typeof s.snap)}
            aria-label="Snap"
            title="Snap edges and markers (hold Alt to bypass)"
          >
            <option value="off">Snap off</option>
            <option value="beat">Snap: beat</option>
            <option value="bar">Snap: bar</option>
            <option value="section">Snap: sections</option>
          </select>
          <select className="btn select" value={s.rate} onChange={(e) => s.setRate(Number(e.target.value))} aria-label="Playback speed" title="Playback speed">
            {SPEEDS.map((r) => (
              <option key={r} value={r}>
                {Math.round(r * 100)}%
              </option>
            ))}
          </select>
        </div>
        <button className="btn ghost icon-btn help-btn" onClick={props.onHelp} aria-label="Shortcuts and help" title="Shortcuts and help (?)">
          <Icon name="help" />
        </button>
      </div>
      <p className="hints muted small">
        {s.rate < 1 && <span className="warn-text">Slower speeds also lower the pitch. </span>}
        <span className="desktop-only">Space play · S split · M mark · ? all shortcuts</span>
        <span className="touch-only">Tap a section or marker to edit · pinch to zoom · long-press to select</span>
        {song && (
          <span className="meta">
            {formatTime(song.asset.durationSec, 0)} · {(song.asset.sampleRate / 1000).toFixed(1)} kHz ·{' '}
            <span data-testid="peaks-from">waveform {song.peaksFrom === 'cache' ? 'from cache' : 'computed'}</span>
          </span>
        )}
      </p>
    </>
  );
}
