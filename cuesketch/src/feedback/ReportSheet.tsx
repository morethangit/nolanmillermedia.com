import { useEffect, useState } from 'react';
import { Sheet } from '../Sheet';
import { diagnostics, sendReport, type Kind } from './feedback';

const KINDS: { id: Kind; label: string }[] = [
  { id: 'bug', label: 'Something broke' },
  { id: 'idea', label: 'Idea or request' },
  { id: 'other', label: 'Other' },
];
const CONTACT_KEY = 'cuesketch.feedbackContact';

/** Report a bug or send an idea. Goes straight to the person who makes CueSketch. */
export function ReportSheet(props: { open: boolean; onClose: () => void; kind?: Kind; prefill?: string }) {
  const [kind, setKind] = useState<Kind>('bug');
  const [message, setMessage] = useState('');
  const [expected, setExpected] = useState('');
  const [contact, setContact] = useState(() => localStorage.getItem(CONTACT_KEY) ?? '');
  const [withDetails, setWithDetails] = useState(true);
  const [details, setDetails] = useState<Record<string, unknown> | null>(null);
  const [website, setWebsite] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'queued'>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!props.open) return;
    setKind(props.kind ?? 'bug');
    setMessage(props.prefill ?? '');
    setExpected('');
    setState('idle');
    setError('');
    void diagnostics().then(setDetails);
  }, [props.open, props.kind, props.prefill]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 3) return setError('Please say what happened.');
    setState('sending');
    setError('');
    if (contact.trim()) localStorage.setItem(CONTACT_KEY, contact.trim());
    else localStorage.removeItem(CONTACT_KEY);
    const r = await sendReport({
      kind,
      message: message.trim(),
      ...(kind === 'bug' && expected.trim() ? { expected: expected.trim() } : {}),
      ...(contact.trim() ? { contact: contact.trim() } : {}),
      ...(withDetails && details ? { details } : {}),
      website,
    });
    if (r === 'sent' || r === 'queued') setState(r);
    else {
      setState('idle');
      setError(r.error);
    }
  };

  const title = kind === 'bug' ? 'Report a bug' : 'Send feedback';
  return (
    <Sheet open={props.open} onClose={props.onClose} title={title}>
      {state === 'sent' || state === 'queued' ? (
        <div className="report-done" role="status">
          <p className="big">{state === 'sent' ? 'Thanks, it’s been sent.' : 'Saved. It will send when you’re back online.'}</p>
          <p className="muted">
            {contact.trim() ? 'You may get a reply at the address you left.' : 'It goes straight to the person who makes CueSketch.'}
          </p>
          <button className="btn primary" onClick={props.onClose}>
            Done
          </button>
        </div>
      ) : (
        <form className="report-form" onSubmit={(e) => void submit(e)}>
          <div className="chips" role="radiogroup" aria-label="What kind of report">
            {KINDS.map((k) => (
              <button type="button" key={k.id} role="radio" aria-checked={kind === k.id} className={`chip ${kind === k.id ? 'on' : ''}`} onClick={() => setKind(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
          <label className="field">
            <span className="label">{kind === 'bug' ? 'What happened? What were you doing just before?' : kind === 'idea' ? 'What would help?' : 'Your message'}</span>
            <textarea className="input" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={5000} autoFocus />
          </label>
          {kind === 'bug' && (
            <label className="field">
              <span className="label">
                What did you expect instead? <span className="muted small">(optional)</span>
              </span>
              <textarea className="input" rows={2} value={expected} onChange={(e) => setExpected(e.target.value)} maxLength={3000} />
            </label>
          )}
          <label className="field">
            <span className="label">
              Email, if you'd like a reply <span className="muted small">(optional, only the developer sees it)</span>
            </span>
            <input className="input" type="email" autoComplete="email" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200} />
          </label>
          {/* Hidden from people; bots fill it in. */}
          <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
          <label className="check">
            <input type="checkbox" checked={withDetails} onChange={(e) => setWithDetails(e.target.checked)} />
            <span>
              Include technical details
              <small className="muted">App version, browser, screen, recent errors and counts for the open project. No audio, files or song names.</small>
            </span>
          </label>
          {withDetails && details && (
            <details className="report-details">
              <summary className="small">See exactly what's included</summary>
              <pre>{JSON.stringify(details, null, 2)}</pre>
            </details>
          )}
          {error && (
            <p className="report-error" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button className="btn primary" type="submit" disabled={state === 'sending'}>
              {state === 'sending' ? 'Sending…' : 'Send'}
            </button>
            <button className="btn ghost" type="button" onClick={props.onClose}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
