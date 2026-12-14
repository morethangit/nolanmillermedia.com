import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from './audio/clock';
import { Icon } from './icons';
import { formatBytes } from './platform';
import { canLinkFiles, canPickFolder } from './storage/files';
import type { ProjectRow } from './storage/db';
import { AUDIO_ACCEPT, useStore } from './store';

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

type Place = 'all' | 'unfiled' | 'trash' | `folder:${string}`;
type Sort = 'edited' | 'name' | 'created' | 'size';
const SORTS: Record<Sort, string> = { edited: 'Last edited', name: 'Name', created: 'Newest first', size: 'Largest first' };
const PLACE_KEY = 'cuesketch.projectsPlace';
const SORT_KEY = 'cuesketch.projectsSort';

/**
 * The project manager: every project on this device, in folders, with a Trash. Folders and the Trash are only how
 * this device organises projects; they don't change the projects or their files.
 */
export function Library(props: { open: boolean; onClose: () => void; onBackup: (id: string) => void; onSave: (how: 'save' | 'saveAs' | 'folder' | 'chooseFolder') => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const library = useStore((s) => s.library);
  const folders = useStore((s) => s.folders);
  const current = useStore((s) => s.doc?.id);
  const currentTitle = useStore((s) => s.doc?.title);
  const recent = useStore((s) => s.recentFiles);
  const link = useStore((s) => s.fileLink);
  const files = canLinkFiles();
  const st = useStore.getState();
  const [query, setQuery] = useState('');
  const [place, setPlaceState] = useState<Place>(() => (localStorage.getItem(PLACE_KEY) as Place) || 'all');
  const [sort, setSortState] = useState<Sort>(() => (localStorage.getItem(SORT_KEY) as Sort) || 'edited');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [folderEdit, setFolderEdit] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [newName, setNewName] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const stemsRef = useRef<HTMLInputElement>(null);
  const projRef = useRef<HTMLInputElement>(null);

  const setPlace = (p: Place) => {
    localStorage.setItem(PLACE_KEY, p);
    setPlaceState(p);
    setPicked(new Set());
    setMenu(null);
  };
  const setSort = (s: Sort) => {
    localStorage.setItem(SORT_KEY, s);
    setSortState(s);
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
    if (!props.open) return;
    // Read the store fresh: `st` is a new object after every change, and refreshing sets state.
    const s = useStore.getState();
    void s.refreshLibrary();
    void s.refreshFiles();
    void navigator.storage?.estimate?.().then((e) => e.usage != null && e.quota && setUsage({ used: e.usage, quota: e.quota }));
    setPicked(new Set());
    setMenu(null);
    setMaking(false);
  }, [props.open]);

  // A folder that was deleted elsewhere: fall back to everything.
  const folderId = place.startsWith('folder:') ? place.slice(7) : null;
  const placeOk = !folderId || folders.some((f) => f.id === folderId);
  const where: Place = placeOk ? place : 'all';

  const live = library.filter((r) => !r.trashedAt);
  const trash = library.filter((r) => r.trashedAt);
  const known = new Set(folders.map((f) => f.id));
  const inPlace = (r: ProjectRow) =>
    where === 'trash' ? !!r.trashedAt
    : r.trashedAt ? false
    : where === 'all' ? true
    : where === 'unfiled' ? !r.folderId || !known.has(r.folderId)
    : r.folderId === folderId;
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const out = library.filter((r) => inPlace(r) && (!q || `${r.title} ${(r.songTitles ?? []).join(' ')}`.toLowerCase().includes(q)));
    const created = (r: ProjectRow) => r.doc.createdAt ?? r.updatedAt;
    out.sort((a, b) =>
      where === 'trash' ? (b.trashedAt ?? '').localeCompare(a.trashedAt ?? '')
      : sort === 'name' ? a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })
      : sort === 'created' ? created(b).localeCompare(created(a))
      : sort === 'size' ? b.audioBytes - a.audioBytes
      : b.updatedAt.localeCompare(a.updatedAt),
    );
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, folders, where, q, sort]);

  const count = (p: Place) => library.filter((r) => (p === 'trash' ? !!r.trashedAt : !r.trashedAt && (p === 'all' || (p === 'unfiled' ? !r.folderId || !known.has(r.folderId) : r.folderId === p.slice(7))))).length;
  const folderName = (id?: string) => folders.find((f) => f.id === id)?.name;
  const placeName = where === 'all' ? 'All projects' : where === 'unfiled' ? 'Not in a folder' : where === 'trash' ? 'Trash' : (folderName(folderId!) ?? '');
  const ids = [...picked].filter((id) => rows.some((r) => r.id === id));

  const open = (id: string) => {
    void st.openProject(id);
    props.onClose();
  };
  const startNew = (how: 'song' | 'stems') => {
    st.setNewProjectPrefs({ ...(newName.trim() ? { title: newName.trim() } : {}), ...(folderId && where !== 'trash' ? { folderId } : {}) });
    (how === 'song' ? audioRef : stemsRef).current?.click();
  };
  const addFolder = async () => {
    const id = await st.createFolder(newFolder || 'New folder');
    setNewFolder('');
    setPlace(`folder:${id}`);
  };
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const dropTo = (folder: string | null) => (e: React.DragEvent) => {
    e.preventDefault();
    setDropOn(null);
    const id = e.dataTransfer.getData('text/x-cuesketch-project');
    if (!id) return;
    const moving = picked.has(id) ? ids : [id];
    void (folder === 'trash' ? st.trashProjects(moving) : st.moveProjects(moving, folder));
    setPicked(new Set());
  };
  const dropProps = (key: string, folder: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('text/x-cuesketch-project')) return;
      e.preventDefault();
      setDropOn(key);
    },
    onDragLeave: () => setDropOn((d) => (d === key ? null : d)),
    onDrop: dropTo(folder),
  });

  const navBtn = (p: Place, label: string, icon: 'stack' | 'folder' | 'trash', drop?: string | null) => (
    <button
      className={`pm-place ${where === p ? 'on' : ''} ${dropOn === p ? 'drop' : ''}`}
      aria-current={where === p ? 'true' : undefined}
      onClick={() => setPlace(p)}
      {...(drop !== undefined ? dropProps(p, drop) : {})}
    >
      <Icon name={icon} size={16} />
      <span>{label}</span>
      <span className="muted small">{count(p)}</span>
    </button>
  );

  return (
    <dialog ref={ref} className="projects-view" aria-label="Projects" onClose={() => props.open && props.onClose()}>
      <header className="pm-head">
        <h2>Projects</h2>
        <input className="input pm-search" type="search" placeholder="Search projects and songs" aria-label="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="pm-head-actions">
          <button className="btn primary" onClick={() => setMaking(!making)} aria-expanded={making}>
            <Icon name="plus" size={16} /> New project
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
          {files && (
            <button className="btn" onClick={() => projRef.current?.click()} title="Bring in a .cuesketch file as a copy on this device">
              Import…
            </button>
          )}
        </div>
        <button className="btn ghost icon-btn pm-close" onClick={props.onClose} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
      </header>

      {making && (
        <section className="pm-new" aria-label="New project">
          <label className="field">
            <span className="label">Name</span>
            <input className="input" aria-label="New project name" value={newName} placeholder="From the song's title" onChange={(e) => setNewName(e.target.value)} autoFocus />
          </label>
          <div className="field">
            <span className="label">
              Start it from{folderId && where !== 'trash' ? <span className="muted small"> · goes in “{folderName(folderId)}”</span> : null}
            </span>
            <div className="row">
              <button className="btn primary" onClick={() => startNew('song')}>
                A song file…
              </button>
              <button className="btn" onClick={() => startNew('stems')}>
                Its stems…
              </button>
            </div>
          </div>
          <p className="muted small">More songs can be added to a project later, for a set list.</p>
        </section>
      )}

      <div className="pm-body">
        <nav className="pm-side" aria-label="Folders">
          {navBtn('all', 'All projects', 'stack')}
          {folders.length > 0 && navBtn('unfiled', 'Not in a folder', 'stack', null)}
          <span className="label pm-side-label">Folders</span>
          {folders.map((f) =>
            folderEdit === f.id ? (
              <input
                key={f.id}
                className="input small"
                aria-label={`Rename folder ${f.name}`}
                defaultValue={f.name}
                autoFocus
                onBlur={(e) => {
                  void st.renameFolder(f.id, e.target.value);
                  setFolderEdit(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setFolderEdit(null);
                  }
                }}
              />
            ) : (
              <div key={f.id}>{navBtn(`folder:${f.id}`, f.name, 'folder', f.id)}</div>
            ),
          )}
          <form
            className="pm-addfolder"
            onSubmit={(e) => {
              e.preventDefault();
              void addFolder();
            }}
          >
            <input className="input small" placeholder="New folder" aria-label="New folder name" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} />
            <button className="btn small" type="submit" aria-label="Add folder">
              <Icon name="plus" size={14} />
            </button>
          </form>
          <div className="pm-side-end">
            {navBtn('trash', 'Trash', 'trash', 'trash')}
            {usage && (
              <div className="pm-usage small muted" title="Audio, projects and the separation model on this device">
                <div className="bar" aria-hidden>
                  <span style={{ width: `${Math.min(100, (usage.used / usage.quota) * 100).toFixed(1)}%` }} />
                </div>
                {formatBytes(usage.used)} used on this device
              </div>
            )}
          </div>
        </nav>

        <main className="pm-main">
          {current && where !== 'trash' && (
            <section className="pm-current" aria-label="Files">
              <div>
                <strong>Open now: {currentTitle}</strong>
                <div className="muted small" data-testid="file-status">
                  {files
                    ? link
                      ? `Saves to ${link.folder ? `${link.folder}/` : ''}${link.name}. Save (⌘S) updates that file; it never makes a copy.`
                      : 'Save picks a file once; after that, Save (⌘S) updates the same file.'
                    : 'Save shares or downloads “Project name.cuesketch” each time; when your Files app asks, choose Replace to keep one file.'}
                </div>
              </div>
              <div className="row">
                <button className="btn small" onClick={() => props.onSave('save')}>
                  Save
                </button>
                {files && (
                  <button className="btn small" onClick={() => props.onSave('saveAs')}>
                    Save as…
                  </button>
                )}
                {files && canPickFolder() && (
                  <button className="btn small" onClick={() => props.onSave('folder')} title="Saves as “Project name.cuesketch” in the folder you choose (asked once)">
                    Save to folder
                  </button>
                )}
                {files && canPickFolder() && (
                  <button className="btn ghost small" onClick={() => props.onSave('chooseFolder')}>
                    Change folder…
                  </button>
                )}
              </div>
            </section>
          )}

          <div className="pm-bar">
            <h3>{placeName}</h3>
            {folderId && where !== 'trash' && (
              <>
                <button className="btn ghost small" onClick={() => setFolderEdit(folderId)}>
                  Rename folder
                </button>
                <button
                  className="btn ghost small"
                  onClick={() => confirm(`Delete the folder “${placeName}”? Its projects stay, just not in a folder.`) && void st.deleteFolder(folderId).then(() => setPlace('all'))}
                >
                  Delete folder
                </button>
              </>
            )}
            <span className="pm-spacer" />
            {where === 'trash' ? (
              trash.length > 0 && (
                <button className="btn small danger" onClick={() => confirm(`Delete ${trash.length} project${trash.length > 1 ? 's' : ''} for good? This can't be undone.`) && void st.emptyTrash()}>
                  Empty Trash
                </button>
              )
            ) : (
              <label className="pm-sort small">
                <select className="input small" aria-label="Sort projects" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  {(Object.keys(SORTS) as Sort[]).map((k) => (
                    <option key={k} value={k}>
                      Sort: {SORTS[k]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {ids.length > 0 && (
            <div className="pm-bulk" role="toolbar" aria-label="Selected projects">
              <strong>{ids.length} selected</strong>
              {where === 'trash' ? (
                <>
                  <button className="btn small" onClick={() => void st.restoreProjects(ids).then(() => setPicked(new Set()))}>
                    Restore
                  </button>
                  <button
                    className="btn small danger"
                    onClick={() => confirm(`Delete ${ids.length} project${ids.length > 1 ? 's' : ''} for good?`) && void Promise.all(ids.map((id) => st.removeProject(id))).then(() => setPicked(new Set()))}
                  >
                    Delete for good
                  </button>
                </>
              ) : (
                <>
                  <MoveSelect folders={folders} label="Move selected to folder" onMove={(f) => void st.moveProjects(ids, f).then(() => setPicked(new Set()))} />
                  <button className="btn small danger" onClick={() => void st.trashProjects(ids).then(() => setPicked(new Set()))}>
                    Move to Trash
                  </button>
                </>
              )}
              <button className="btn ghost small" onClick={() => setPicked(new Set())}>
                Clear
              </button>
            </div>
          )}

          <ul className="lib-list" aria-label={placeName}>
            {rows.map((r) => {
              const trashed = !!r.trashedAt;
              return (
                <li
                  key={r.id}
                  className={`${r.id === current ? 'current' : ''} ${picked.has(r.id) ? 'picked' : ''}`}
                  draggable={!trashed && renaming !== r.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/x-cuesketch-project', r.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                >
                  <input type="checkbox" className="pm-check" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.title}`} />
                  {renaming === r.id ? (
                    <input
                      className="input pm-rename"
                      aria-label={`New name for ${r.title}`}
                      defaultValue={r.title}
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => {
                        if (e.target.value.trim() && e.target.value !== r.title) void st.renameProjectById(r.id, e.target.value);
                        setRenaming(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setRenaming(null);
                        }
                      }}
                    />
                  ) : (
                    <button className="lib-row" onClick={() => (trashed ? toggle(r.id) : open(r.id))} title={trashed ? undefined : `Open ${r.title}`}>
                      <strong>
                        {r.title}
                        {r.id === current && <span className="pm-badge">open</span>}
                      </strong>
                      <span className="muted small">
                        {[r.songCount > 1 ? `${r.songCount} songs` : null, formatTime(r.durationSec, 0), `${r.sectionCount} sections`, `${r.markerCount} markers`, formatBytes(r.audioBytes)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {r.songCount > 1 && <span className="small lib-songs">{r.songTitles.join(' · ')}</span>}
                      <span className="muted small">
                        {trashed
                          ? `In the Trash since ${ago(r.trashedAt!)} · deleted for good after 30 days`
                          : `Edited ${ago(r.updatedAt)} · ${r.lastBackupAt ? `saved to a file ${ago(r.lastBackupAt)}` : 'not saved to a file'}`}
                        {where === 'all' && !trashed && folderName(r.folderId) ? ` · in ${folderName(r.folderId)}` : ''}
                      </span>
                    </button>
                  )}
                  {trashed ? (
                    <div className="pm-row-actions">
                      <button className="btn small" onClick={() => void st.restoreProjects([r.id])}>
                        Restore
                      </button>
                      <button className="btn small danger" onClick={() => confirm(`Delete “${r.title}” for good? This can't be undone.`) && void st.removeProject(r.id)}>
                        Delete for good
                      </button>
                    </div>
                  ) : (
                    <button className="btn ghost" aria-label={`More for ${r.title}`} aria-expanded={menu === r.id} onClick={() => setMenu(menu === r.id ? null : r.id)}>
                      ⋯
                    </button>
                  )}
                  {menu === r.id && !trashed && (
                    <div className="lib-more">
                      <button
                        className="btn small"
                        onClick={() => {
                          setMenu(null);
                          setRenaming(r.id);
                        }}
                      >
                        Rename
                      </button>
                      <MoveSelect folders={folders} value={r.folderId && known.has(r.folderId) ? r.folderId : ''} label={`Move ${r.title} to folder`} onMove={(f) => void st.moveProjects([r.id], f)} />
                      <button className="btn small" onClick={() => void st.duplicateProject(r.id).then(() => setMenu(null))}>
                        Duplicate
                      </button>
                      <button className="btn small" onClick={() => props.onBackup(r.id)}>
                        Save a copy…
                      </button>
                      <button className="btn small danger" onClick={() => void st.trashProjects([r.id]).then(() => setMenu(null))}>
                        Move to Trash
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
            {!rows.length && (
              <li className="muted pm-empty">
                {q ? 'No matches.' : where === 'trash' ? 'The Trash is empty.' : live.length ? 'No projects here. Drag one in, or use ⋯ → Move.' : 'No projects yet. Make one with New project.'}
              </li>
            )}
          </ul>

          {files && recent.length > 0 && where !== 'trash' && (
            <details className="recent" open>
              <summary className="label">Recent files ({recent.length})</summary>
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
            </details>
          )}
          <p className="note">
            Projects are saved on this device as you work. Folders and the Trash only organise this device; a project's
            file (.cuesketch, with the audio inside) is for backups and moving to another device. The Home Screen app and
            Safari keep separate storage.
          </p>
        </main>
      </div>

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
          } else st.setNewProjectPrefs(null);
        }}
      />
      <input
        ref={stemsRef}
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const fs = [...(e.target.files ?? [])];
          e.target.value = '';
          if (fs.length) {
            props.onClose();
            void st.importStems(fs);
          } else st.setNewProjectPrefs(null);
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
    </dialog>
  );
}

function MoveSelect(props: { folders: { id: string; name: string }[]; value?: string; label: string; onMove: (folderId: string | null) => void }) {
  return (
    <select className="input small" aria-label={props.label} value={props.value ?? 'pick'} onChange={(e) => e.target.value !== 'pick' && props.onMove(e.target.value || null)}>
      {props.value === undefined && <option value="pick">Move to…</option>}
      <option value="">No folder</option>
      {props.folders.map((f) => (
        <option key={f.id} value={f.id}>
          {f.name}
        </option>
      ))}
    </select>
  );
}
