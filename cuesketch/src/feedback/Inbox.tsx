import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../icons';

type Row = { id: number; created_at: string; kind: string; message: string; expected: string | null; contact: string | null; details: Record<string, unknown> | null; status: string };
const KEY = 'cuesketch.adminKey';

/** The owner's inbox of reports, at /#inbox. Needs the admin key (FEEDBACK_ADMIN_KEY), kept on this device. */
export function Inbox(props: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState(() => localStorage.getItem(KEY) ?? '');
  const [draft, setDraft] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [show, setShow] = useState<'new' | 'all'>('new');

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const load = useCallback(async () => {
    if (!key) return;
    setErr('');
    try {
      const res = await fetch('/api/feedback', { headers: { 'x-admin-key': key }, cache: 'no-store' });
      if (res.status === 401) {
        localStorage.removeItem(KEY);
        setKey('');
        return setErr('That key isn’t right.');
      }
      if (!res.ok) return setErr(`Couldn’t load reports (${res.status}).`);
      setRows(((await res.json()) as { reports: Row[] }).reports);
    } catch {
      setErr('No connection.');
    }
  }, [key]);
  useEffect(() => void load(), [load]);

  const mark = async (id: number, status: 'new' | 'done') => {
    setRows((r) => r?.map((x) => (x.id === id ? { ...x, status } : x)) ?? null);
    await fetch('/api/feedback', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-admin-key': key }, body: JSON.stringify({ id, status }) }).catch(() => undefined);
  };

  const list = rows?.filter((r) => show === 'all' || r.status !== 'done') ?? [];
  const fresh = rows?.filter((r) => r.status !== 'done').length ?? 0;
  return (
    <dialog ref={ref} className="projects-view inbox" aria-label="Feedback inbox" onClose={props.onClose}>
      <header className="pm-head">
        <h2>Feedback inbox</h2>
        {key && (
          <div className="pm-head-actions">
            <div className="seg" role="radiogroup" aria-label="Show">
              <button className={`btn small ${show === 'new' ? 'primary' : ''}`} role="radio" aria-checked={show === 'new'} onClick={() => setShow('new')}>
                Open ({fresh})
              </button>
              <button className={`btn small ${show === 'all' ? 'primary' : ''}`} role="radio" aria-checked={show === 'all'} onClick={() => setShow('all')}>
                All ({rows?.length ?? 0})
              </button>
            </div>
            <button className="btn small" onClick={() => void load()}>
              Refresh
            </button>
            <button
              className="btn ghost small"
              onClick={() => {
                localStorage.removeItem(KEY);
                setKey('');
                setRows(null);
              }}
            >
              Forget key
            </button>
          </div>
        )}
        <button className="btn ghost icon-btn pm-close" onClick={props.onClose} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
      </header>
      <main className="pm-main">
        {!key ? (
          <form
            className="inbox-key"
            onSubmit={(e) => {
              e.preventDefault();
              localStorage.setItem(KEY, draft.trim());
              setKey(draft.trim());
            }}
          >
            <p>This is the developer's inbox for bug reports. Enter the inbox key to read them.</p>
            <input className="input" type="password" aria-label="Inbox key" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
            <button className="btn primary" type="submit">
              Open inbox
            </button>
            {err && <p className="report-error">{err}</p>}
          </form>
        ) : (
          <>
            {err && <p className="report-error">{err}</p>}
            {rows && !list.length && <p className="muted">{show === 'new' ? 'Nothing open. 🎉' : 'No reports yet.'}</p>}
            <ul className="inbox-list">
              {list.map((r) => (
                <li key={r.id} className={r.status === 'done' ? 'done' : ''}>
                  <header>
                    <span className={`inbox-kind ${r.kind}`}>{r.kind === 'bug' ? 'Bug' : r.kind === 'idea' ? 'Idea' : 'Other'}</span>
                    <strong>#{r.id}</strong>
                    <span className="muted small">{new Date(r.created_at).toLocaleString()}</span>
                    {r.details && typeof r.details.version === 'string' && <span className="muted small">v{r.details.version}</span>}
                    <span className="pm-spacer" />
                    <button className="btn small" onClick={() => void mark(r.id, r.status === 'done' ? 'new' : 'done')}>
                      {r.status === 'done' ? 'Reopen' : 'Mark done'}
                    </button>
                  </header>
                  <p className="inbox-msg">{r.message}</p>
                  {r.expected && (
                    <p className="inbox-msg">
                      <span className="muted">Expected: </span>
                      {r.expected}
                    </p>
                  )}
                  {r.contact && (
                    <p className="small">
                      Reply to: <a href={`mailto:${r.contact}?subject=${encodeURIComponent(`Your CueSketch report #${r.id}`)}`}>{r.contact}</a>
                    </p>
                  )}
                  {r.details && (
                    <details>
                      <summary className="small">Technical details</summary>
                      <pre>{JSON.stringify(r.details, null, 2)}</pre>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </dialog>
  );
}
