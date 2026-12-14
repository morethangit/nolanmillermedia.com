import { ExportView } from './export/ExportView';
import { MixerSheet } from './MixerSheet';
import { HelpSheet } from './HelpSheet';
import { Icon } from './icons';
import { looksLikeStems } from './audio/stems';
import { useEffect, useRef, useState } from 'react';
import { engine } from './audio/AudioEngine';
import { BackupSheet } from './BackupSheet';
import { CalibrateSheet } from './CalibrateSheet';
import { applyUpdate, useDevice } from './device';
import { DeviceSheet } from './DeviceSheet';
import { Inspector } from './Inspector';
import { InstallSheet } from './InstallSheet';
import { Library } from './Library';
import { ReportSheet } from './feedback/ReportSheet';
import { Inbox } from './feedback/Inbox';
import { TapTempoSheet } from './TapTempoSheet';
import { PaletteSheet } from './palette/PaletteSheet';
import { LayersSheet } from './LayersSheet';
import { SongsSheet } from './SongsSheet';
import { Readout } from './Readout';
import { textOn } from './color/color';
import { AUDIO_ACCEPT, needsBackup, useStore } from './store';
import { Timeline } from './timeline/Timeline';
import { Toolbar } from './Toolbar';

const STAGE_TEXT = { reading: 'Opening', decoding: 'Decoding audio', waveform: 'Drawing waveform', saving: 'Saving' } as const;
type SheetName = 'report' | 'install' | 'device' | 'library' | 'backup' | 'calibrate' | 'tap' | 'palettes' | 'layers' | 'songs' | 'export' | 'stems' | 'help' | null;

export function App() {
  const d = useDevice();
  const project = useStore((s) => s.project);
  const song = useStore((s) => s.song);
  const audioMissing = useStore((s) => s.audioMissing);
  const loading = useStore((s) => s.loading);
  const error = useStore((s) => s.error);
  const notice = useStore((s) => s.notice);
  const playing = useStore((s) => s.playing);
  const activeLayerId = useStore((s) => s.activeLayer);
  const songCount = useStore((s) => s.doc?.songs.length ?? 0);
  const songIndex = useStore((s) => s.doc?.songs.findIndex((x) => x.id === s.project?.songId) ?? 0);
  const activeLayer = project?.layers.find((l) => l.id === activeLayerId);
  const lastBackupAt = useStore((s) => s.lastBackupAt);
  const libraryCount = useStore((s) => s.library.filter((r) => !r.trashedAt).length);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [reportPrefill, setReportPrefill] = useState<string | undefined>(undefined);
  const report = (prefill?: string) => {
    setReportPrefill(prefill);
    setSheet('report');
  };
  const [inbox, setInbox] = useState(() => location.hash === '#inbox');
  useEffect(() => {
    const on = () => setInbox(location.hash === '#inbox');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const [paletteEdit, setPaletteEdit] = useState<string | null>(null);
  const [backupId, setBackupId] = useState<string | undefined>();
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const relinkRef = useRef<HTMLInputElement>(null);
  const stemsRef = useRef<HTMLInputElement>(null);
  const close = () => setSheet(null);
  const openPicker = () => fileRef.current?.click();
  const openBackup = (id?: string) => {
    setBackupId(id);
    setSheet('backup');
  };
  const st = useStore.getState();
  const doSave = async (how?: 'save' | 'saveAs' | 'folder' | 'chooseFolder') => {
    const r = await useStore.getState().save(how);
    if (r === 'share') openBackup();
    return r;
  };
  const doSaveRef = useRef(doSave);
  doSaveRef.current = doSave;
  const updatedAt = useStore((s) => s.doc?.updatedAt);
  const saving = useStore((s) => s.saving);
  const openSpan = useStore((s) => s.openSpan);
  const openSpanName = useStore((s) => {
    const m = s.openSpan ? s.project?.markers.find((x) => x.id === s.openSpan) : undefined;
    return m ? m.label || s.project?.layers.find((l) => l.id === m.layerId)?.name || 'Effect' : '';
  });
  const fileLink = useStore((s) => s.fileLink);
  const nStems = useStore((s) => s.project?.audio.stems.length ?? 0);
  const stemsBusy = useStore((s) => !!s.stemsBusy);
  const unsaved = !!updatedAt && (!lastBackupAt || updatedAt > lastBackupAt);

  // ⌘S / Ctrl+S saves (even while typing in a field); ⇧⌘S is Save as.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⌘P / Ctrl+P opens the export sheets (print from there) instead of printing the editor.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p' && !e.altKey && !e.shiftKey) {
        if (!useStore.getState().project || document.querySelector('dialog[open]')) return;
        e.preventDefault();
        setSheet('export');
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's' || e.altKey) return;
      e.preventDefault();
      if (!useStore.getState().doc || document.querySelector('dialog[open]')) return;
      void doSaveRef.current(e.shiftKey ? 'saveAs' : 'save');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const s = useStore.getState();
    void s.restoreLast();
    void s.refreshLibrary();
    void s.loadPaletteLibrary();
  }, []);

  // Drag and drop anywhere: audio starts a project, a .cuesketch/.json imports one.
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
      const files = [...(e.dataTransfer?.files ?? [])];
      const proj = files.find((x) => /\.(cuesketch|json|zip)$/i.test(x.name));
      if (proj) return void useStore.getState().importProject(proj);
      const audio = files.filter((x) => x.type.startsWith('audio/') || /\.(mp3|wav|aiff?|m4a|aac|flac|ogg|opus|mp4)$/i.test(x.name));
      if (!audio.length) return;
      const s = useStore.getState();
      const n = audio.length;
      if (looksLikeStems(audio.map((x) => x.name))) {
        if (s.project?.audio.mix && confirm(`These look like stems. Add them as stems of “${s.project.title}”?\n\nOK adds them to this song. Cancel offers other options.`))
          return void s.addStems(audio);
        if (confirm(`Make one song from these ${n} stems?\n\nOK makes one song with a mix of them. Cancel imports each file as its own song.`))
          return void s.importStems(audio, !!s.doc && confirm(`Add the new song to “${s.doc.title}”?\n\nOK adds it to this project. Cancel starts a new project.`));
      }
      if (s.doc && confirm(`Add ${n > 1 ? `these ${n} songs` : `“${audio[0]!.name}”`} to “${s.doc.title}”?\n\nOK adds to this project. Cancel starts a new project.`))
        void s.addSongs(audio);
      else if (n > 1) void (async () => {
        await s.importAudio(audio[0]!);
        await useStore.getState().addSongs(audio.slice(1));
      })();
      else void s.importAudio(audio[0]!);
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

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea, [contenteditable], dialog')) return;
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return; // a sheet is open
      const s = useStore.getState();
      if (!s.project) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if (e.key === '?' && !mod) {
        e.preventDefault();
        setSheet('help');
        return;
      }
      if (mod || e.altKey || !s.song) return;
      // Typing a letter right after marking labels that marker (M still marks; it's the tap key).
      if (s.lastMarked && e.key.length === 1 && /\p{L}/u.test(e.key) && e.key.toLowerCase() !== 'm' && !e.repeat) {
        if (s.typeLabel(e.key)) {
          e.preventDefault();
          return;
        }
      }
      if (e.key !== ' ' && e.key.toLowerCase() !== 'm' && e.key !== 'Shift') s.forgetMarked();
      const keys: Record<string, () => void> = {
        ' ': () => void s.togglePlay(),
        l: s.toggleLoop,
        m: () => s.mark(engine.time - stampLag(e)),
        s: s.splitAtPlayhead,
        p: () => s.splitPalette(),
        '[': () => s.jumpMarker(-1),
        ']': () => s.jumpMarker(1),
        ArrowLeft: () => s.skip(e.shiftKey ? -1 : -5),
        ArrowRight: () => s.skip(e.shiftKey ? 1 : 5),
        Home: () => s.seek(0),
        PageUp: () => {
          const d = s.doc!;
          const i = d.songs.findIndex((x) => x.id === s.project!.songId);
          if (i > 0) void s.openSong(d.songs[i - 1]!.id);
        },
        PageDown: () => {
          const d = s.doc!;
          const i = d.songs.findIndex((x) => x.id === s.project!.songId);
          if (i < d.songs.length - 1) void s.openSong(d.songs[i + 1]!.id);
        },
        '=': () => s.zoom(1.6),
        '+': () => s.zoom(1.6),
        '-': () => s.zoom(1 / 1.6),
        '0': s.fit,
        Delete: s.deleteSelected,
        Backspace: s.deleteSelected,
        Escape: () => {
          if (s.selected) s.select(null);
          else s.setSelection(null);
        },
      };
      if (e.shiftKey && /^Digit[0-9]$/.test(e.code) && !e.repeat) {
        e.preventDefault();
        const n = Number(e.code.slice(5));
        if (n === 0) s.setActiveLayer(null);
        else {
          const l = s.project.layers[n - 1];
          if (l) s.setActiveLayer(l.id);
        }
        return;
      }
      if (/^[1-9]$/.test(e.key) && !e.repeat) {
        e.preventDefault();
        s.quickPalette(Number(e.key));
        return;
      }
      const fn = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] ?? keys[e.key];
      if (fn) {
        e.preventDefault();
        if (!e.repeat) fn();
      }
    };
    // Space on a focused button would also "press" it on key-up; it only plays and pauses.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' && (e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('dialog')) e.preventDefault();
    };
    addEventListener('keydown', onKey);
    addEventListener('keyup', onKeyUp);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const nudge = needsBackup(project, lastBackupAt);

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => setSheet('library')} aria-label="Projects">
          <img src="/icon.svg" alt="" width={28} height={28} />
          <span>CueSketch</span>
          {nudge && <span className="dot warn" title="Not backed up" />}
        </button>
        <div className="song">
          {project ? (
            <button className="song-switch" onClick={() => setSheet('songs')} aria-label={`Songs in ${project.projectTitle}: ${project.title}`} title="Songs in this project">
              {(songCount > 1 || project.projectTitle !== project.title) && <span className="proj-title">{project.projectTitle}</span>}
              <span className="song-title">
                {songCount > 1 && <span className="muted">{songIndex + 1}/{songCount} </span>}
                {project.title} ▾
              </span>
            </button>
          ) : (
            <span className="song-title">No song loaded</span>
          )}
        </div>
        <Readout />
        {project && song && (
          <nav className="song-tools" aria-label="Song tools">
            <button className="btn tool" onClick={() => setSheet('stems')} aria-label={nStems ? `Stems (${nStems})` : 'Stems'} title="Stems: mute, solo, suggest hits, separate">
              <Icon name="stems" />
              <span className="lbl">Stems</span>
              {nStems > 0 && <span className="count">{nStems}</span>}
              {stemsBusy && <span className="spinner tiny" aria-hidden />}
            </button>
            <button
              className="btn tool"
              onClick={() => {
                setPaletteEdit(null);
                setSheet('palettes');
              }}
              aria-label="Palettes"
              title="Palettes (1–9 apply the song's palettes)"
            >
              <Icon name="palette" />
              <span className="lbl">Palettes</span>
            </button>
            <button className="btn tool" onClick={() => setSheet('export')} aria-label="Export" title="Cue sheets, CSV, MIDI and more for programming (⌘P)">
              <Icon name="export" />
              <span className="lbl">Export</span>
            </button>
          </nav>
        )}
        <nav className="actions">
          <button className="btn report-btn" onClick={() => report()} aria-label="Report a bug" title="Report a bug or suggest an idea">
            <Icon name="bug" size={18} />
            <span className="lbl">Report a bug</span>
          </button>
          {project && (
            <button
              className={`btn save-btn ${unsaved ? 'unsaved' : ''}`}
              onClick={() => void doSave()}
              disabled={saving}
              title={fileLink ? `Save to ${fileLink.name} (⌘S)` : 'Save the project to a file (⌘S)'}
              aria-label={unsaved ? 'Save (unsaved changes)' : 'Save'}
            >
              {saving ? 'Saving…' : 'Save'}
              {unsaved && !saving && <span className="dot warn" aria-hidden />}
            </button>
          )}
          {!d.standalone && (
            <button className="btn install-btn" onClick={() => setSheet('install')} aria-label="Install">
              <span aria-hidden className="ico"><Icon name="install" size={18} /></span>
              <span className="lbl">Install</span>
            </button>
          )}
          <button className="btn ghost" onClick={() => setSheet('device')} aria-label="This device">
            <span className={`dot ${d.online ? 'ok' : 'warn'}`} aria-hidden /> <span className="lbl">Device</span>
          </button>
        </nav>
      </header>

      <main className={`workspace ${project ? 'has-project' : ''}`}>
        {project && song && (
          <>
            <div className="main-col">
              <Timeline />
              <Toolbar
                onHelp={() => setSheet('help')}
                onStems={() => setSheet('stems')}
                onPalettes={() => {
                  setPaletteEdit(null);
                  setSheet('palettes');
                }}
                onExport={() => setSheet('export')}
              />
            </div>
            <Inspector
            onBackup={() => void doSave()}
            onTapTempo={() => setSheet('tap')}
            onHelp={() => setSheet('help')}
            onPalettes={(id) => {
              setPaletteEdit(id ?? null);
              setSheet('palettes');
            }}
          />
          </>
        )}
        {project && audioMissing && !loading && (
          <section className="empty">
            <h1>{project.title}</h1>
            <p>
              This project's audio isn't on this device yet. Choose the same file (“{project.audio.mix?.name}”); CueSketch
              checks its fingerprint so the markers line up.
            </p>
            <button className="btn primary big" onClick={() => relinkRef.current?.click()}>
              Re-link audio…
            </button>
          </section>
        )}
        {!project && !loading && (
          <section className="empty">
            <h1>One song in, one lighting idea map out.</h1>
            <ol className="steps" aria-label="How it works">
              <li>
                <span className="n">1</span>
                <strong>Import</strong>
                <span className="muted small">a song or its stems; tempo and sections are detected</span>
              </li>
              <li>
                <span className="n">2</span>
                <strong>Sketch</strong>
                <span className="muted small">split sections, tap markers on the hits, give each part a look</span>
              </li>
              <li>
                <span className="n">3</span>
                <strong>Program</strong>
                <span className="muted small">print cue sheets and executor lists for the desk</span>
              </li>
            </ol>
            <button className="btn primary big" onClick={openPicker}>
              Import a song
            </button>
            {libraryCount > 0 && (
              <p>
                <button className="btn" onClick={() => setSheet('library')}>
                  Open a project ({libraryCount})
                </button>
              </p>
            )}
            <p>
              <button className="btn ghost" onClick={() => stemsRef.current?.click()}>
                Start from stems…
              </button>
            </p>
            <p className="muted small">MP3, WAV, AIFF, M4A/AAC or FLAC · or drop files anywhere · nothing is uploaded</p>
          </section>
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
        <button className="btn round" disabled={!song} onClick={() => st.jumpMarker(-1)} aria-label="Previous marker" title="Previous marker ([)">
          <Icon name="prev" />
        </button>
        <button
          className="btn round play"
          disabled={!song}
          onClick={() => void st.togglePlay()}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          <Icon name={playing ? 'pause' : 'play'} size={26} />
        </button>
        <button className="btn round" disabled={!song} onClick={() => st.jumpMarker(1)} aria-label="Next marker" title="Next marker (])">
          <Icon name="next" />
        </button>
        <button className="btn split" disabled={!song} onClick={st.splitAtPlayhead} aria-label="Split section at playhead" title="Split (S)">
          <Icon name="split" size={18} />
          <span className="lbl">Split</span>
        </button>
        <button
          className="btn layer-btn"
          disabled={!song}
          onClick={() => setSheet('layers')}
          aria-label={`Marker layer: ${activeLayer?.name ?? 'Markers'}`}
          title="Marker layers"
        >
          <span className="layer-dot" style={{ background: activeLayer?.color ?? 'var(--muted)' }} />
          <span className="layer-btn-name">{activeLayer?.name ?? 'Layers'}</span>
        </button>
        <button
          className="btn mark"
          disabled={!song}
          style={activeLayer && song ? { background: activeLayer.color, borderColor: activeLayer.color, color: textOn(activeLayer.color) } : undefined}
          // pointerdown, not click: a click fires on release, ~100 ms after the tap.
          onPointerDown={(e) => {
            if (e.button === 0) st.mark(engine.time - stampLag(e));
          }}
          // Enter marks; Space never does (it's play/pause everywhere, even with Mark focused).
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              st.mark();
            }
          }}
          aria-label={openSpan ? 'End effect span' : activeLayer?.kind === 'fx' ? 'Start effect span' : 'Add marker'}
          title={openSpan ? 'End the effect span (M)' : 'Mark (M)'}
        >
          {openSpan ? (
            <span className="mark-two">End<small>{openSpanName}</small></span>
          ) : activeLayer ? (
            <span className="mark-two">{activeLayer.kind === 'fx' ? 'Start' : 'Mark'}<small>{activeLayer.name}</small></span>
          ) : (
            'Mark'
          )}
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
          if (f) void st.importAudio(f);
        }}
      />
      <input
        ref={relinkRef}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        data-testid="relink-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void st.relinkAudio(f);
        }}
      />

      <input
        ref={stemsRef}
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        hidden
        data-testid="import-stems-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void st.importStems(files);
        }}
      />

      {dragging && (
        <div className="dropzone" aria-hidden>
          Drop a song, stems or a backup
        </div>
      )}

      {error && (
        <div className="toast error" role="alert">
          {error}
          <button
            className="btn small"
            onClick={() => {
              const e = error;
              st.dismissError();
              report(`I got this error: “${e}”\n\nWhat I was doing: `);
            }}
          >
            Report
          </button>
          <button className="btn small" onClick={st.dismissError}>
            OK
          </button>
        </div>
      )}
      {notice && !error && (
        <div className="toast" role="status">
          {notice}
          <button className="btn small" onClick={st.dismissNotice}>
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
      <DeviceSheet open={sheet === 'device'} onClose={close} onCalibrate={() => setSheet('calibrate')} />
      <ExportView open={sheet === 'export'} onClose={close} />
      <MixerSheet open={sheet === 'stems'} onClose={close} />
      <HelpSheet open={sheet === 'help'} onClose={close} onReport={() => report()} />
      <ReportSheet open={sheet === 'report'} onClose={close} prefill={reportPrefill} />
      {inbox && (
        <Inbox
          onClose={() => {
            history.replaceState(null, '', location.pathname + location.search);
            setInbox(false);
          }}
        />
      )}
      <Library open={sheet === 'library'} onClose={close} onBackup={(id) => openBackup(id)} onSave={(how) => void doSave(how).then((r) => r === 'saved' && close())} />
      <BackupSheet open={sheet === 'backup'} projectId={backupId} onClose={close} />
      <CalibrateSheet open={sheet === 'calibrate'} onClose={close} />
      <TapTempoSheet open={sheet === 'tap'} onClose={close} />
      <LayersSheet open={sheet === 'layers'} onClose={close} />
      <SongsSheet open={sheet === 'songs'} onClose={close} />
      <PaletteSheet open={sheet === 'palettes'} onClose={close} editId={paletteEdit} />
    </div>
  );
}

/** Seconds of song time between the physical input and now, so taps land where they happened. */
function stampLag(e: { timeStamp: number }): number {
  if (!engine.playing) return 0;
  const lag = (performance.now() - e.timeStamp) / 1000;
  return lag > 0 && lag < 0.5 ? lag * engine.rate : 0;
}
