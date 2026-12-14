import { Component, type ReactNode } from 'react';
import { errorReport, logError, setInflight } from './crash';
import { ReportSheet } from './feedback/ReportSheet';

/** Shows what went wrong instead of a blank page, with a way to copy the details and recover. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; copied: boolean; reporting: boolean }> {
  state = { error: null as Error | null, copied: false, reporting: false };

  static getDerivedStateFromError(error: Error) {
    return { error, copied: false, reporting: false };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    logError(error.message, `${error.stack ?? ''}\n--- components ---${info.componentStack ?? ''}`);
  }

  render() {
    const { error, copied, reporting } = this.state;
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
          <button className="btn report-btn" onClick={() => this.setState({ reporting: true })}>
            Report this problem
          </button>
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
        <p className="muted small">Report it (the details go along automatically) so it can be fixed.</p>
        <ReportSheet open={reporting} onClose={() => this.setState({ reporting: false })} prefill={`The app stopped with: “${error.message}”\n\nWhat I was doing: `} />
      </div>
    );
  }
}
