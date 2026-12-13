import { useEffect, useRef, useState } from 'react';
import { formatTime } from './audio/clock';
import { formatBytes } from './platform';
import { canLinkFiles, canPickFolder } from './storage/files';
import { Sheet } from './Sheet';
import { AUDIO_ACCEPT, useStore } from './store';

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function Library(props: { open: boolean; onClose: () => void; onBackup: (id: string) => void; onSave: (how: 'save' | 'saveAs' | 'folder' | 'chooseFolder') => void }) {
  const library = useStore((s) => s.library);
  const current = useStore((s) => s.project?.id);
  const recent = useStore((s) => s.recentFiles);
  const link = useStore((s) => s.fileLink);
  const files = canLinkFiles();
  const st = useStore.getState();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const projRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!props.open) return;
    // Read the store fresh here: `st` is a new object after every change, and refreshing sets state, so depending
    // on it would refresh in a loop while the sheet is open.
    const s = useStore.getState();
    void s.refreshLibrary();
    void s.refreshFiles();
  }, [props.open]);

  const q = query.trim().toLowerCase();
  const rows = q ? library.filter((r) => `${r.title} ${(r.songTitles ?? []).join(' ')}`.toLowerCase().includes(q)) : library;

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Projects">
      <section className="file-box" aria-label="Files">
        <div className="lib-actions">
          <button className="btn primary" onClick={() => audioRef.current?.click()}>
            New from a song…
          </button>
          {files ? (
            <button
              className="btn"
              onClick={() => {
                props.onClose();
                void st.openFile();
              }}
            >
              Open file…
            </button>
          ) : (
            <button className="btn" onClick={() => projRef.current?.click()}>
              Open / import file…
            </button>
          )}
        </div>
        {current && (
          <div className="lib-actions">
            <button className="btn" onClick={() => props.onSave('save')}>
              Save
            </button>
            {files && (
              <button className="btn" onClick={() => props.onSave('saveAs')}>
                Save as…
              </button>
            )}
            {files && canPickFolder() && (
              <button className="btn" onClick={() => props.onSave('folder')} title="Saves as “Project name.cuesketch” in the folder you choose (asked once)">
                Save to folder
              </button>
            )}
            {files && canPickFolder() && (
              <button className="btn ghost small" onClick={() => props.onSave('chooseFolder')}>
                Change folder…
              </button>
            )}
          </div>
        )}
        <p className="muted small" data-testid="file-status">
          {files
            ? link
              ? `This project saves to ${link.folder ? `${link.folder}/` : ''}${link.name}. Save (⌘S) updates that file; it never makes a copy.`
              : 'Save picks a file once; after that, Save (⌘S) updates the same file.'
            : 'This browser can’t keep writing to one file. Save shares or downloads “Project name.cuesketch” each time; when your Files app asks, choose Replace to keep one file.'}
        </p>
        {files && recent.length > 0 && (
          <div className="recent">
            <span className="label">Open recent</span>
            <ul>
              {recent.map((r, i) => (
                <li key={`${r.name}${i}`}>
                  <button
                    className="recent-row"
                    onClick={() => {
                      props.onClose();
                      void st.openRecent(i);
                    }}
                  >
                    <strong>{r.title}</strong>
                    <span className="muted small">
                      {r.name} · {ago(r.at)}
                    </span>
                  </button>
                  <button className="btn ghost small" aria-label={`Remove ${r.name} from recent`} onClick={() => void st.forgetRecent(i)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <span className="label">On this device</span>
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
                {[
                  r.songCount > 1 ? `${r.songCount} songs` : null,
                  formatTime(r.durationSec, 0),
                  `${r.sectionCount} sections`,
                  `${r.markerCount} markers`,
                  formatBytes(r.audioBytes),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {r.songCount > 1 && <span className="small lib-songs">{r.songTitles.join(' · ')}</span>}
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
                  Save a copy…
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
        Projects are saved on this device automatically as you work. Files (.cuesketch, with the audio inside) are for
        backups and for moving a project to another device. The Home Screen app and Safari keep separate storage.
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
