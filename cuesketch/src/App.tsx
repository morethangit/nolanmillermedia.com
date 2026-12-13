import { useState } from 'react';
import { applyUpdate, useDevice } from './device';
import { DeviceSheet } from './DeviceSheet';
import { InstallSheet } from './InstallSheet';

const LANES = ['Sections', 'Waveform', 'Markers', 'Intensity / energy'];

export function App() {
  const d = useDevice();
  const [sheet, setSheet] = useState<'install' | 'device' | null>(null);
  const close = () => setSheet(null);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={28} height={28} />
          <span>CueSketch</span>
        </div>
        <div className="song">
          <span className="song-title">No song loaded</span>
        </div>
        <div className="readout" aria-label="Position">
          <span className="time">0:00.0</span>
          <span className="muted">1.1</span>
        </div>
        <nav className="actions">
          {!d.standalone && (
            <button className="btn" onClick={() => setSheet('install')}>
              Install
            </button>
          )}
          <button className="btn ghost" onClick={() => setSheet('device')} aria-label="This device">
            <span className={`dot ${d.online ? 'ok' : 'warn'}`} aria-hidden /> <span className="device-label">Device</span>
          </button>
        </nav>
      </header>

      <main className="workspace">
        <section className="empty">
          <h1>One song in, one lighting idea map out.</h1>
          <p>
            Import a song or a set of stems, mark the sections and hits, then give each section a palette, mood and
            intensity. Everything stays on this device.
          </p>
          <button className="btn primary big" disabled title="Arrives in Phase 1">
            Import a song
          </button>
          <p className="muted small">Audio import arrives in Phase 1.</p>
        </section>
        <div className="lanes" aria-hidden>
          {LANES.map((l) => (
            <div key={l} className="lane">
              <span>{l}</span>
            </div>
          ))}
        </div>
      </main>

      <footer className="transport" aria-label="Transport">
        <button className="btn round" disabled aria-label="Previous marker">
          ⏮
        </button>
        <button className="btn round play" disabled aria-label="Play">
          ▶
        </button>
        <button className="btn round" disabled aria-label="Next marker">
          ⏭
        </button>
        <button className="btn mark" disabled aria-label="Add marker">
          Mark
        </button>
      </footer>

      {d.sw === 'update-ready' && (
        <div className="toast" role="status">
          A new version is ready.
          <button className="btn small primary" onClick={applyUpdate}>
            Reload
          </button>
        </div>
      )}

      <InstallSheet open={sheet === 'install'} onClose={close} />
      <DeviceSheet open={sheet === 'device'} onClose={close} />
    </div>
  );
}
