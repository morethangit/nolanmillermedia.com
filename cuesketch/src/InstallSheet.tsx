import { install, useDevice } from './device';
import { installPath } from './platform';
import { Sheet } from './Sheet';

export function InstallSheet(props: { open: boolean; onClose: () => void }) {
  const d = useDevice();
  const path = installPath({
    ua: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: d.standalone,
    hasPrompt: d.installPrompt !== null,
  });
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Install CueSketch">
      {path === 'installed' && <p>You're running the installed app. It works offline.</p>}
      {path === 'prompt' && (
        <>
          <p>Install CueSketch as an app. It opens in its own window and works offline.</p>
          <button className="btn primary" onClick={() => void install().then(props.onClose)}>
            Install
          </button>
        </>
      )}
      {path === 'ios-share' && (
        <ol className="steps">
          <li>
            Tap <strong>Share</strong> <span aria-hidden>(the square with an arrow)</span> in the toolbar. In Safari it
            may be under the <strong>⋯</strong> button.
          </li>
          <li>
            Scroll down and tap <strong>Add to Home Screen</strong>.
          </li>
          <li>
            Leave <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.
          </li>
          <li>Open CueSketch from your Home Screen from now on.</li>
        </ol>
      )}
      {path === 'mac-safari' && (
        <ol className="steps">
          <li>
            In the menu bar choose <strong>File → Add to Dock…</strong>
          </li>
          <li>
            Click <strong>Add</strong>. CueSketch opens from the Dock in its own window.
          </li>
        </ol>
      )}
      {path === 'browser-menu' && (
        <p>
          Open your browser's menu and look for <strong>Install app</strong> or <strong>Add to Home Screen</strong>. In
          Chrome and Edge there is also an install icon at the right of the address bar.
        </p>
      )}
      {path !== 'installed' && (
        <p className="note">
          The installed app keeps its own storage, separate from the browser. Projects you make in the browser won't
          appear in the app; move them with a backup export (coming in Phase 2).
        </p>
      )}
    </Sheet>
  );
}
