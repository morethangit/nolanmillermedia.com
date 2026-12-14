import { useMemo, useRef, useState } from 'react';
import { LISTEN_PRESETS, STEM_COLORS, STEM_KINDS, STEM_NAMES, mixerGains, pickOnsets } from './audio/stems';
import type { Stem, StemKind } from './model/types';
import { Sheet } from './Sheet';
import { Icon } from './icons';
import { SeparatePanel } from './separate/SeparatePanel';
import { AUDIO_ACCEPT, useStore } from './store';

/** Stems: add them, mix them, solo what to listen for, and turn a stem's onsets into markers. */
export function MixerSheet(props: { open: boolean; onClose: () => void }) {
  const project = useStore((s) => s.project);
  const busy = useStore((s) => s.stemsBusy);
  const missing = useStore((s) => s.stemsMissing);
  const engineKind = useStore((s) => s.engineKind);
  const showStems = useStore((s) => s.showStems);
  const selection = useStore((s) => s.selection);
  const st = useStore.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [hitsFor, setHitsFor] = useState<string | null>(null);
  if (!project) return null;
  const audio = project.audio;
  const stems = audio.stems;
  const gains = mixerGains(audio);
  const mix = audio.mixChannel ?? { gainDb: 0, muted: stems.length > 0, solo: false };
  const kinds = new Set(stems.map((s) => s.kind));
  const soloKinds = stems.filter((s) => s.solo).map((s) => s.kind);

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Stems">
      {busy && (
        <p className="busy" role="status">
          <span className="spinner small" aria-hidden /> {busy}
        </p>
      )}
      {!stems.length ? (
        <>
          <p className="muted small">
            Stems are the separate parts of a song: drums, bass, vocals, keys, click. Solo the drums to mark every hit, or the
            vocals to find each phrase, then have CueSketch suggest markers from a stem's hits.
          </p>
          <p>
            <button className="btn primary" onClick={() => fileRef.current?.click()} disabled={!!busy}>
              Add stem files…
            </button>
          </p>
        </>
      ) : (
        <>
          <div className="listen" role="group" aria-label="Listen for">
            <span className="muted small">Listen for</span>
            <button className={`btn small ${soloKinds.length ? '' : 'on'}`} aria-pressed={!soloKinds.length} onClick={() => st.listenFor(null)}>
              Everything
            </button>
            {LISTEN_PRESETS.filter((p) => p.kinds.some((k) => kinds.has(k))).map((p) => {
              const on = soloKinds.length > 0 && p.kinds.filter((k) => kinds.has(k)).every((k) => soloKinds.includes(k)) && soloKinds.every((k) => p.kinds.includes(k));
              return (
                <button key={p.id} className={`btn small ${on ? 'on' : ''}`} aria-pressed={on} title={p.hint} onClick={() => st.listenFor(on ? null : p.kinds)}>
                  {p.name}
                </button>
              );
            })}
          </div>
          <div className="mixer" role="list" aria-label="Mixer">
            <Strip
              name={audio.mixFromStems ? 'Mix of stems' : 'Full mix'}
              color="var(--wave)"
              gainDb={mix.gainDb}
              muted={mix.muted}
              solo={mix.solo}
              audible={!!gains.mix}
              onChange={(p) => st.setMixChannel(p)}
            />
            {stems.map((s) => (
              <div key={s.id} role="listitem" className="strip-wrap">
                <Strip
                  name={s.label}
                  color={s.color}
                  gainDb={s.gainDb}
                  muted={s.muted}
                  solo={s.solo}
                  audible={!!gains[s.id]}
                  onChange={(p) => st.setStem(s.id, p)}
                  extra={
                    <>
                      <select
                        className="input kind small"
                        value={s.kind}
                        aria-label={`${s.label} kind`}
                        onChange={(e) => {
                          const kind = e.target.value as StemKind;
                          st.setStem(s.id, { kind, color: STEM_COLORS[kind] });
                        }}
                      >
                        {STEM_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {STEM_NAMES[k]}
                          </option>
                        ))}
                      </select>
                      <button className={`btn small ${hitsFor === s.id ? 'on' : ''}`} aria-expanded={hitsFor === s.id} aria-label={`Suggest hits from ${s.label}`} onClick={() => setHitsFor(hitsFor === s.id ? null : s.id)} disabled={!s.analysis}>
                        Suggest hits
                      </button>
                      <button
                        className="btn small ghost icon-btn remove"
                        aria-label={`Remove ${s.label}`}
                        title="Remove this stem"
                        onClick={() => {
                          if (confirm(`Remove the “${s.label}” stem from this song? (Undo brings it back.)`)) st.removeStem(s.id);
                        }}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </>
                  }
                />
                {hitsFor === s.id && s.analysis && <SuggestHits stem={s} selection={selection} onDone={() => setHitsFor(null)} />}
              </div>
            ))}
          </div>
          <div className="row-actions">
            <button className="btn" onClick={() => fileRef.current?.click()} disabled={!!busy}>
              Add more stems…
            </button>
            <label className="check">
              <input type="checkbox" checked={showStems} onChange={(e) => st.setShowStems(e.target.checked)} /> Show stem lanes on the timeline
            </label>
          </div>
          {missing > 0 && (
            <p className="warn-text small" role="alert">
              {missing} stem file{missing > 1 ? 's are' : ' is'} not on this device. Add {missing > 1 ? 'them' : 'it'} again to hear {missing > 1 ? 'them' : 'it'}.
            </p>
          )}
          <p className="muted small">
            Playback: {engineKind === 'media' ? 'streamed from disk (uses less memory; stays within a few ms)' : 'decoded in memory (sample-accurate)'}.
            Change it under This device.
          </p>
        </>
      )}
      <SeparatePanel />
      <details className="help">
        <summary>Where do stems come from?</summary>
        <ul>
          <li>
            <strong>Multitracks you already have</strong>: worship and backing-track services (MultiTracks.com, Loop Community)
            and band sessions export one file per part. Use the files exactly as exported so they line up.
          </li>
          <li>
            <strong>Separation apps</strong>: Ultimate Vocal Remover (free, desktop), Logic Pro's Stem Splitter, Moises or
            LALAL.AI split a finished song into drums, bass, vocals and other.
          </li>
          <li>
            <strong>Here</strong>: “Separate this song” above runs a separation model in this browser. Nothing is uploaded.
          </li>
        </ul>
        <p className="muted small">
          Stems should start at the same moment as the song. Names like “Drums”, “Bass”, “Vox”, “Keys” or “Click” are recognised.
          Stem files stay on this device. A full backup (.cuesketch) includes them, so it gets bigger.
        </p>
      </details>
      <p className="note">Your audio stays on this device. Nothing is uploaded.</p>
      <input
        ref={fileRef}
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        hidden
        data-testid="stems-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void st.addStems(files);
        }}
      />
    </Sheet>
  );
}

function Strip(props: {
  name: string;
  color: string;
  gainDb: number;
  muted: boolean;
  solo: boolean;
  audible: boolean;
  onChange: (p: { gainDb?: number; muted?: boolean; solo?: boolean }) => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className={`strip ${props.audible ? '' : 'silent'}`} role={props.extra ? undefined : 'listitem'} aria-label={props.name}>
      <span className="strip-name">
        <span className="layer-dot" style={{ background: props.color }} />
        {props.name}
      </span>
      <button className={`btn small ms ${props.muted ? 'on mute' : ''}`} aria-pressed={props.muted} aria-label={`Mute ${props.name}`} onClick={() => props.onChange({ muted: !props.muted })}>
        M
      </button>
      <button className={`btn small ms ${props.solo ? 'on solo' : ''}`} aria-pressed={props.solo} aria-label={`Solo ${props.name}`} onClick={() => props.onChange({ solo: !props.solo })}>
        S
      </button>
      <input
        type="range"
        className="fader"
        min={-30}
        max={6}
        step={1}
        value={props.gainDb}
        aria-label={`${props.name} level`}
        aria-valuetext={`${props.gainDb > 0 ? '+' : ''}${props.gainDb} dB`}
        onChange={(e) => props.onChange({ gainDb: Number(e.target.value) })}
        onDoubleClick={() => props.onChange({ gainDb: 0 })}
      />
      <span className="db muted small">{props.gainDb <= -30 ? '−∞' : `${props.gainDb > 0 ? '+' : ''}${props.gainDb}`}</span>
      {props.extra && <span className="strip-extra">{props.extra}</span>}
    </div>
  );
}

function SuggestHits(props: { stem: Stem; selection: { start: number; end: number } | null; onDone: () => void }) {
  const [sens, setSens] = useState(0.35);
  const [inSel, setInSel] = useState(!!props.selection);
  const st = useStore.getState();
  const times = useMemo(() => {
    const all = pickOnsets(props.stem.analysis!, sens, 0.09);
    const r = inSel ? props.selection : null;
    return r ? all.filter((t) => t >= r.start && t <= r.end) : all;
  }, [props.stem, sens, inSel, props.selection]);
  return (
    <div className="hits-suggest" role="group" aria-label={`Suggest hits from ${props.stem.label}`}>
      <label className="field">
        <span className="muted small">Fewer, stronger hits ←→ more hits</span>
        <input type="range" min={0} max={0.95} step={0.05} value={0.95 - sens} aria-label="How many hits" onChange={(e) => setSens(0.95 - Number(e.target.value))} />
      </label>
      {props.selection && (
        <label className="check">
          <input type="checkbox" checked={inSel} onChange={(e) => setInSel(e.target.checked)} /> Only in the A–B selection
        </label>
      )}
      <button
        className="btn primary small"
        disabled={!times.length}
        onClick={() => {
          const n = st.suggestHits(props.stem.id, times);
          useStore.setState({ notice: n ? `Added ${n} markers on the “${props.stem.label} hits” layer. Undo removes them.` : 'Those hits are already marked.' });
          props.onDone();
        }}
      >
        Add {times.length} marker{times.length === 1 ? '' : 's'}
      </button>
    </div>
  );
}
