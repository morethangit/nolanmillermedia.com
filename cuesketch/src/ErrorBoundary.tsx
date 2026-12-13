import { Component, type ReactNode } from 'react';
import { errorReport, logError, setInflight } from './crash';

/** Shows what went wrong instead of a blank page, with a way to copy the details and recover. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; copied: boolean }> {
  state = { error: null as Error | null, copied: false };

  static getDerivedStateFromError(error: Error) {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    logError(error.message, `${error.stack ?? ''}\n--- components ---${info.componentStack ?? ''}`);
  }

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(errorReport());
        this.setState({ copied: true });
      } catch {
        /* clipboard blocked: the text is on screen to select */
      }
    };
    return (
      <div className="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>CueSketch hit an error and stopped drawing. Your work is saved up to your last edit.</p>
        <pre>{error.message}</pre>
        <div className="row">
          <button className="btn primary" onClick={() => location.reload()}>
            Reload
          </button>
          <button
            className="btn"
            onClick={() => {
              // Reopen without restoring the last project.
              setInflight('safe');
              location.reload();
            }}
          >
            Reload without opening the song
          </button>
          <button className="btn" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy details'}
          </button>
        </div>
        <p className="muted small">Copy the details and send them to me so I can fix it.</p>
      </div>
    );
  }
}
