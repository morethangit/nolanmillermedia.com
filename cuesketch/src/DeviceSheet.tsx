import { useEffect, useState } from 'react';
import { clearErrors, errorReport, errors } from './crash';
import { refreshStorage, requestPersist, useDevice, type SwState } from './device';
import { formatBytes } from './platform';
import { Sheet } from './Sheet';
import { useTheme } from './theme';
import { useStore } from './store';

const swText: Record<SwState, string> = {
  unsupported: 'Not supported in this browser',
  registering: 'Starting…',
  active: 'Ready: works offline',
  'offline-ready': 'Ready: works offline',
  'update-ready': 'Update downloaded',
  error: 'Failed to start',
};

export function DeviceSheet(props: { open: boolean; onClose: () => void; onCalibrate: () => void }) {
  const d = useDevice();
  const [theme, setTheme] = useTheme();
  const latency = useStore((x) => x.latencyMs);
  const engineChoice = useStore((x) => x.engineChoice);
  useEffect(() => {
    if (props.open) void refreshStorage();
  }, [props.open]);
  const s = d.storage;
  return (
    <Sheet open={props.open} onClose={props.onClose} title="This device">
      <dl className="facts">
        <dt>Offline</dt>
        <dd data-testid="sw-state">{swText[d.sw]}</dd>
        <dt>Running as</dt>
        <dd>{d.standalone ? 'Installed app' : 'Browser tab'}</dd>
        <dt>Network</dt>
        <dd>{d.online ? 'Online' : 'Offline'}</dd>
        <dt>Storage used</dt>
        <dd data-testid="storage">{s ? `${formatBytes(s.usage)} of ${formatBytes(s.quota)}` : '—'}</dd>
        <dt>Storage kept</dt>
        <dd>
          {s?.persisted === true && 'Persistent: the browser won’t clear it on its own'}
          {s?.persisted === false && (
            <>
              Best effort: the browser may clear it under pressure{' '}
              <button className="btn small" onClick={() => void requestPersist()}>
                Ask again
              </button>
            </>
          )}
          {(s === null || s.persisted === null) && 'Unknown'}
        </dd>
        <dt>Cross-origin isolated</dt>
        <dd data-testid="isolated">{d.isolated ? 'Yes' : 'No'} <span className="muted">(needed for fast in-app stem separation)</span></dd>
        <dt>Stem playback</dt>
        <dd>
          <div className="seg" role="radiogroup" aria-label="Stem playback">
            {(
              [
                ['auto', 'Automatic'],
                ['buffer', 'In memory'],
                ['media', 'Streamed'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} role="radio" aria-checked={engineChoice === k} className={engineChoice === k ? 'on' : ''} onClick={() => useStore.getState().setEngineChoice(k)}>
                {label}
              </button>
            ))}
          </div>
          <div className="muted small">
            In memory is sample-accurate but needs about 20 MB per stem-minute. Streamed uses little memory and keeps stems within a
            few ms. Automatic streams on iPhone and iPad, and for very long sets of stems.
          </div>
        </dd>
        <dt>Tap timing</dt>
        <dd>
          {latency} ms offset{' '}
          <button className="btn small" onClick={props.onCalibrate}>
            Calibrate
          </button>
        </dd>
        <dt>Problems log</dt>
        <dd data-testid="problems">
          <ProblemsLog />
        </dd>
        <dt>Theme</dt>
        <dd>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {(['dark', 'light'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)}>
                {t === 'dark' ? 'Dark' : 'Light'}
              </button>
            ))}
          </div>
        </dd>
        <dt>Version</dt>
        <dd>{__APP_VERSION__}</dd>
      </dl>
      <p className="note">Your audio and projects stay on this device. Nothing is uploaded.</p>
    </Sheet>
  );
}

function ProblemsLog() {
  const [list, setList] = useState(errors);
  const [copied, setCopied] = useState(false);
  if (!list.length) return <span className="muted">No errors recorded</span>;
  return (
    <>
      {list.length} error{list.length > 1 ? 's' : ''}, latest: <span className="muted">{list[0]!.message}</span>{' '}
      <button
        className="btn small"
        onClick={() =>
          void navigator.clipboard.writeText(errorReport()).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>{' '}
      <button
        className="btn small ghost"
        onClick={() => {
          clearErrors();
          setList([]);
        }}
      >
        Clear
      </button>
    </>
  );
}
