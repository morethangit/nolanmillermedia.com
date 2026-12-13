import { useEffect, useRef, useState } from 'react';
import { formatTime } from './audio/clock';
import { formatBytes } from './platform';
import { Sheet } from './Sheet';
import { AUDIO_ACCEPT, useStore } from './store';

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function Library(props: { open: boolean; onClose: () => void; onBackup: (id: string) => void }) {
  const library = useStore((s) => s.library);
  const current = useStore((s) => s.project?.id);
  const st = useStore.getState();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const projRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (props.open) void st.refreshLibrary();
  }, [props.open, st]);

  const q = query.trim().toLowerCase();
  const rows = q ? library.filter((r) => `${r.title} ${r.artist ?? ''}`.toLowerCase().includes(q)) : library;

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Projects">
      <div className="lib-actions">
        <button className="btn primary" onClick={() => audioRef.current?.click()}>
          New from a song…
        </button>
        <button className="btn" onClick={() => projRef.current?.click()}>
          Import backup…
        </button>
      </div>
      {library.length > 4 && (
        <input className="input" type="search" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <ul className="lib-list">
        {rows.map((r) => (
          <li key={r.id} className={r.id === current ? 'current' : ''}>
            <button
              className="lib-row"
              onClick={() => {
                void st.openProject(r.id);
                props.onClose();
              }}
            >
              <strong>{r.title}</strong>
              <span className="muted small">
                {[r.artist, formatTime(r.durationSec, 0), `${r.sectionCount} sections`, `${r.markerCount} markers`, formatBytes(r.audioBytes)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="muted small">
                Edited {ago(r.updatedAt)} · {r.lastBackupAt ? `backed up ${ago(r.lastBackupAt)}` : 'never backed up'}
              </span>
            </button>
            <button className="btn ghost" aria-label={`More for ${r.title}`} aria-expanded={expanded === r.id} onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
              ⋯
            </button>
            {expanded === r.id && (
              <div className="lib-more">
                <button className="btn small" onClick={() => props.onBackup(r.id)}>
                  Back up…
                </button>
                <button className="btn small" onClick={() => void st.duplicateProject(r.id)}>
                  Duplicate
                </button>
                <button
                  className="btn small danger"
                  onClick={() => {
                    if (confirm(`Delete “${r.title}” from this device? This can't be undone. Back it up first if you might want it.`))
                      void st.removeProject(r.id);
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </li>
        ))}
        {!rows.length && <li className="muted">{q ? 'No matches.' : 'No projects yet. Start one from a song.'}</li>}
      </ul>
      <p className="note">
        Projects live on this device. The Home Screen app and Safari keep separate storage; use Back up and Import backup to
        move projects between them or to another device.
      </p>
      <input
        ref={audioRef}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            props.onClose();
            void st.importAudio(f);
          }
        }}
      />
      {/* No accept filter: iOS greys out unknown extensions like .cuesketch. */}
      <input
        ref={projRef}
        type="file"
        hidden
        data-testid="project-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            props.onClose();
            void st.importProject(f);
          }
        }}
      />
    </Sheet>
  );
}
