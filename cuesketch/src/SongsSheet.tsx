import { useRef } from 'react';
import { formatTime } from './audio/clock';
import { Sheet } from './Sheet';
import { AUDIO_ACCEPT, useStore } from './store';

/** The songs in this project (a set list): open, add, reorder, remove; and the project's name. */
export function SongsSheet(props: { open: boolean; onClose: () => void }) {
  const doc = useStore((s) => s.doc);
  const project = useStore((s) => s.project);
  const st = useStore.getState();
  const addRef = useRef<HTMLInputElement>(null);
  if (!doc || !project) return null;
  const total = doc.songs.reduce((a, s) => a + (s.audio.mix?.durationSec ?? 0), 0);
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Songs in this project">
      <label className="field">
        <span className="label">Project name</span>
        <input className="input" value={project.projectTitle} onChange={(e) => st.renameProject(e.target.value)} onBlur={st.endGesture} aria-label="Project name" />
      </label>
      <p className="muted small">
        {doc.songs.length} song{doc.songs.length > 1 ? 's' : ''} · {formatTime(total, 0)}. Palettes, themes and marker layers are shared by every song in
        the project.
      </p>
      <ol className="songs">
        {doc.songs.map((s, i) => {
          const cur = s.id === project.songId;
          const a = s.analysis;
          return (
            <li key={s.id} className={cur ? 'current' : ''}>
              <button
                className="song-open"
                aria-current={cur}
                onClick={() => {
                  void st.openSong(s.id);
                  props.onClose();
                }}
              >
                <span className="song-num">{i + 1}</span>
                <span className="song-main">
                  <strong>{s.title}</strong>
                  <span className="muted small">
                    {[
                      s.artist,
                      s.audio.mix ? formatTime(s.audio.mix.durationSec, 0) : 'no audio',
                      a?.bpm ? `${Math.round(a.bpm)} BPM` : null,
                      a?.key,
                      `${s.sections.length} sections`,
                      `${s.markers.length} markers`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </button>
              <div className="song-tools">
                <button className="btn small ghost" disabled={i === 0} aria-label={`Move ${s.title} up`} onClick={() => st.moveSong(s.id, -1)}>
                  ↑
                </button>
                <button className="btn small ghost" disabled={i === doc.songs.length - 1} aria-label={`Move ${s.title} down`} onClick={() => st.moveSong(s.id, 1)}>
                  ↓
                </button>
                <button
                  className="btn small ghost danger"
                  disabled={doc.songs.length < 2}
                  aria-label={`Remove ${s.title}`}
                  title={doc.songs.length < 2 ? 'A project needs at least one song' : undefined}
                  onClick={() => confirm(`Remove “${s.title}” and its plan from this project? This can't be undone.`) && void st.removeSong(s.id)}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="actions-row">
        <button className="btn primary" onClick={() => addRef.current?.click()}>
          Add songs…
        </button>
      </div>
      <p className="muted small">PageUp / PageDown switch to the previous or next song.</p>
      <input
        ref={addRef}
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        hidden
        data-testid="add-songs-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) {
            props.onClose();
            void st.addSongs(files);
          }
        }}
      />
    </Sheet>
  );
}
