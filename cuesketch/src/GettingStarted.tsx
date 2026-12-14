import { useState } from 'react';
import { Icon } from './icons';
import type { Project } from './model/types';

const KEY = 'cuesketch.gettingStarted';

/** First-run checklist: what's done in this song and what's next. Hidden for good once dismissed. */
export function GettingStarted(props: { project: Project; onHelp: () => void }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === 'done');
  if (hidden) return null;
  const p = props.project;
  const steps: [boolean, string][] = [
    [!!p.analysis, 'Analyse the tempo, then check beat 1'],
    [p.sections.filter((s) => s.accepted).length > 1, 'Split it into sections (S)'],
    [p.markers.length > 0, 'Mark the hits (M while it plays)'],
    [p.sections.some((s) => s.paletteId), 'Give a section a palette'],
  ];
  const done = steps.filter(([d]) => d).length;
  const dismiss = () => {
    localStorage.setItem(KEY, 'done');
    setHidden(true);
  };
  return (
    <section className="getting-started" aria-label="Getting started">
      <header>
        <strong>Getting started</strong>
        <span className="muted small">
          {done} of {steps.length}
        </span>
        <button className="btn ghost icon-btn small" onClick={dismiss} aria-label="Hide getting started">
          <Icon name="close" size={16} />
        </button>
      </header>
      <ul>
        {steps.map(([d, text]) => (
          <li key={text} className={d ? 'done' : ''}>
            <span className="tick" aria-hidden>
              {d && <Icon name="check" size={14} />}
            </span>
            <span>
              {text}
              {d && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="small">
        Then export cue sheets for the desk.{' '}
        <button className="link" onClick={props.onHelp}>
          How it works
        </button>
      </p>
    </section>
  );
}
