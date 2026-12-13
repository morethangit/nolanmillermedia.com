import { useEffect, useState } from 'react';
import { formatBytes } from './platform';
import { saveFile } from './share';
import { Sheet } from './Sheet';
import { useStore } from './store';

type Built = { kind: 'bundle' | 'plan'; file: File };

/**
 * Two steps on purpose: building the file takes a moment, and iOS only opens the share sheet
 * from a fresh tap, so "Save" is a second tap once the file is ready.
 */
export function BackupSheet(props: { open: boolean; projectId?: string; onClose: () => void }) {
  const st = useStore.getState();
  const [busy, setBusy] = useState<'bundle' | 'plan' | null>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (props.open) {
      setBuilt(null);
      setErr(null);
      setDone(null);
    }
  }, [props.open, props.projectId]);

  async function build(kind: 'bundle' | 'plan') {
    setBusy(kind);
    setErr(null);
    setDone(null);
    try {
      setBuilt({ kind, file: await st.buildBackup(kind, props.projectId) });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!built) return;
    const r = await saveFile(built.file);
    if (r === 'cancelled') return;
    if (built.kind === 'bundle') await st.backupSaved(props.projectId);
    setDone(r === 'shared' ? 'Saved.' : `Downloaded ${built.file.name}.`);
  }

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Back up project">
      {!built && (
        <div className="choices">
          <button className="choice" disabled={!!busy} onClick={() => void build('bundle')}>
            <strong>Full backup (.cuesketch)</strong>
            <span className="muted small">Plan and audio together. Use this to move between iPhone and computer.</span>
            {busy === 'bundle' && <span className="small">Preparing…</span>}
          </button>
          <button className="choice" disabled={!!busy} onClick={() => void build('plan')}>
            <strong>Plan only (.json)</strong>
            <span className="muted small">Small. On import you re-link the audio file, matched by fingerprint.</span>
            {busy === 'plan' && <span className="small">Preparing…</span>}
          </button>
        </div>
      )}
      {built && (
        <div className="ready">
          <p>
            <strong>{built.file.name}</strong> <span className="muted">· {formatBytes(built.file.size)}</span>
          </p>
          <button className="btn primary big" onClick={() => void save()} data-testid="save-backup">
            Save…
          </button>
          {done && (
            <p role="status" className="ok-text">
              {done}
            </p>
          )}
          <p className="muted small">On iPhone, choose “Save to Files” or AirDrop it to your computer.</p>
        </div>
      )}
      {err && (
        <p role="alert" className="warn-text">
          {err}
        </p>
      )}
    </Sheet>
  );
}
