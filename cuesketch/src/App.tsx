import { useEffect, useRef, useState } from 'react';
import { formatTime } from './audio/clock';
import { applyUpdate, useDevice } from './device';
import { DeviceSheet } from './DeviceSheet';
import { InstallSheet } from './InstallSheet';
import { Readout } from './Readout';
import { AUDIO_ACCEPT, useStore } from './store';
import { Timeline } from './timeline/Timeline';
import { Toolbar } from './Toolbar';

const STAGE_TEXT = { reading: 'Reading', decoding: 'Decoding audio', waveform: 'Drawing waveform', saving: 'Saving' } as const;

export function App() {
  const d = useDevice();
  const song = useStore((s) => s.song);
  const loading = useStore((s) => s.loading);
  const error = useStore((s) => s.error);
  const playing = useStore((s) => s.playing);
  const [sheet, setSheet] = useState<'install' | 'device' | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const close = () => setSheet(null);
  const openPicker = () => fileRef.current?.click();

  useEffect(() => {
    void useStore.getState().restoreLast();
  }, []);

  // Drag and drop anywhere in the window.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      if (--depth <= 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('audio/') || /\.(mp3|wav|aiff?|m4a|aac|flac|ogg|opus|mp4)$/i.test(x.name));
      if (f) void useStore.getState().importFile(f);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragleave', leave);
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);

  // Keyboard shortcuts (desktop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea, [contenteditable], dialog')) return;
      const s = useStore.getState();
      if (!s.song) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const keys: Record<string, () => void> = {
        ' ': () => void s.togglePlay(),
        l: s.toggleLoop,
        L: s.toggleLoop,
        ArrowLeft: () => s.skip(e.shiftKey ? -1 : -5),
        ArrowRight: () => s.skip(e.shiftKey ? 1 : 5),
        Home: () => s.seek(0),
        '=': () => s.zoom(1.6),
        '+': () => s.zoom(1.6),
        '-': () => s.zoom(1 / 1.6),
        '0': s.fit,
        Escape: () => s.setSelection(null),
      };
      const fn = keys[e.key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const s = useStore.getState();

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={28} height={28} />
          <span>CueSketch</span>
        </div>
        <div className="song">
          <span className="song-title" title={song?.asset.name}>
            {song ? song.asset.name.replace(/\.[^.]+$/, '') : 'No song loaded'}
          </span>
        </div>
        <Readout />
        <nav className="actions">
          {!d.standalone && (
            <button className="btn" onClick={() => setSheet('install')}>
              Install
            </button>
          )}
          <button className="btn ghost" onClick={() => setSheet('device')} aria-label="This device">
            <span className={`dot ${d.online ? 'ok' : 'warn'}`} aria-hidden /> Device
          </button>
        </nav>
      </header>

      <main className="workspace">
        {song ? (
          <>
            <Timeline />
            <Toolbar onOpen={openPicker} />
            <div className="lanes" aria-hidden>
              {['Sections', 'Markers', 'Intensity / energy'].map((l) => (
                <div key={l} className="lane">
                  <span>{l}</span>
                  <span className="muted small">Phase 2+</span>
                </div>
              ))}
            </div>
            <p className="muted small meta">
              {formatTime(song.asset.durationSec, 0)} · {(song.asset.sampleRate / 1000).toFixed(1)} kHz ·{' '}
              <span data-testid="peaks-from">waveform {song.peaksFrom === 'cache' ? 'from cache' : 'computed'}</span>
            </p>
          </>
        ) : (
          !loading && (
            <section className="empty">
              <h1>One song in, one lighting idea map out.</h1>
              <p>
                Import a song, then scrub, loop and slow it down to find the moments. Sections, markers and palettes
                come next. Everything stays on this device.
              </p>
              <button className="btn primary big" onClick={openPicker}>
                Import a song
              </button>
              <p className="muted small">MP3, WAV, AIFF, M4A/AAC or FLAC · or drop a file anywhere</p>
            </section>
          )
        )}
        {loading && (
          <div className="loading" role="status" aria-live="polite">
            <div className="spinner" aria-hidden />
            <div>
              <strong>{STAGE_TEXT[loading.stage]}…</strong>
              <div className="muted small">{loading.name}</div>
            </div>
          </div>
        )}
      </main>

      <footer className="transport" aria-label="Transport">
        <button className="btn round" disabled={!song} onClick={() => s.seek(0)} aria-label="Back to start">
          ⏮
        </button>
        <button className="btn round" disabled={!song} onClick={() => s.skip(-5)} aria-label="Back 5 seconds">
          −5
        </button>
        <button
          className="btn round play"
          disabled={!song}
          onClick={() => void s.togglePlay()}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="btn round" disabled={!song} onClick={() => s.skip(5)} aria-label="Forward 5 seconds">
          +5
        </button>
        <button className="btn mark" disabled title="Markers arrive in Phase 2" aria-label="Add marker">
          Mark
        </button>
      </footer>

      <input
        ref={fileRef}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void useStore.getState().importFile(f);
        }}
      />

      {dragging && (
        <div className="dropzone" aria-hidden>
          Drop audio to import
        </div>
      )}

      {error && (
        <div className="toast error" role="alert">
          {error}
          <button className="btn small" onClick={s.dismissError}>
            OK
          </button>
        </div>
      )}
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
