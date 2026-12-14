import { useEffect } from 'react';
import { create } from 'zustand';
import { formatBytes } from '../platform';
import { useStore } from '../store';
import { MODEL, checkDevice, deleteModel, downloadModel, modelReady, separate, type SeparationJob } from './separate';

type Phase =
  | { kind: 'idle' }
  | { kind: 'downloading'; loaded: number; total: number }
  | { kind: 'running'; songId: string; stage: string; done: number; total: number; msPerSegment: number; backend?: string };

type SepState = {
  model: 'unknown' | 'missing' | 'ready';
  phase: Phase;
  confirmDownload: boolean;
  error: string | null;
};

// Lives outside the sheet so a separation keeps going (and can be cancelled) after the sheet closes.
export const useSeparation = create<SepState>(() => ({ model: 'unknown', phase: { kind: 'idle' }, confirmDownload: false, error: null }));
let abort: AbortController | null = null;
let job: SeparationJob | null = null;

const NAMES: Record<string, string> = { drums: 'Drums', bass: 'Bass', other: 'Other', vocals: 'Vocals' };

async function refresh() {
  useSeparation.setState({ model: (await modelReady()) ? 'ready' : 'missing' });
}

async function startDownload() {
  abort = new AbortController();
  useSeparation.setState({ phase: { kind: 'downloading', loaded: 0, total: MODEL.bytes }, confirmDownload: false, error: null });
  try {
    await downloadModel((loaded, total) => useSeparation.setState({ phase: { kind: 'downloading', loaded, total } }), abort.signal);
    useSeparation.setState({ model: 'ready' });
  } catch (e) {
    if (!abort.signal.aborted) useSeparation.setState({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    abort = null;
    useSeparation.setState({ phase: { kind: 'idle' } });
  }
}

async function run() {
  const s = useStore.getState();
  const buffer = s.mixBuffer();
  const p = s.project;
  if (!buffer || !p) return;
  const songId = p.songId;
  const device = checkDevice(buffer.duration);
  useSeparation.setState({ error: null, phase: { kind: 'running', songId, stage: 'Preparing the audio', done: 0, total: 0, msPerSegment: 0 } });
  job = separate(buffer, device, (q) =>
    useSeparation.setState((x) => {
      const prev = x.phase.kind === 'running' ? x.phase : { kind: 'running' as const, songId, stage: '', done: 0, total: 0, msPerSegment: 0 };
      return {
        phase: {
          ...prev,
          stage: q.stage === 'preparing' ? 'Preparing the audio' : q.stage === 'loading' ? 'Loading the model' : 'Separating',
          done: q.done ?? prev.done,
          total: q.total ?? prev.total,
          msPerSegment: q.msPerSegment ?? prev.msPerSegment,
          backend: q.backend ?? prev.backend,
        },
      };
    }),
  );
  try {
    const stems = await job.promise;
    const now = useStore.getState();
    if (now.project?.songId !== songId) {
      useSeparation.setState({ error: 'The song changed while separating, so the stems were not added.' });
      return;
    }
    const files = stems.map((x) => new File([x.wav], `${p.title} - ${NAMES[x.name] ?? x.name}.wav`, { type: 'audio/wav' }));
    if (now.project.audio.stems.some((x) => x.source === 'in-app'))
      now.edit((q) => ({ ...q, audio: { ...q.audio, stems: q.audio.stems.filter((x) => x.source !== 'in-app') } }));
    await useStore.getState().addStems(files, 'in-app');
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (m !== 'cancelled') useSeparation.setState({ error: `Separation failed: ${m}` });
  } finally {
    job = null;
    useSeparation.setState({ phase: { kind: 'idle' } });
  }
}

const mins = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/** "Separate this song": opt-in model download, device warnings, progress and cancel. */
export function SeparatePanel() {
  const project = useStore((s) => s.project);
  const busy = useStore((s) => s.stemsBusy);
  const { model, phase, confirmDownload, error } = useSeparation();
  useEffect(() => {
    void refresh();
  }, []);
  // Nothing to separate without a real mix (a mix made from stems is already separated).
  if (!project?.audio.mix || project.audio.mixFromStems) return null;
  const haveStems = project.audio.stems.length > 0;
  const duration = project.audio.mix.durationSec;
  const hasSeparated = project.audio.stems.some((s) => s.source === 'in-app');
  const device = checkDevice(duration);
  const segments = Math.max(1, Math.ceil(Math.max(0, duration - MODEL.segment) / MODEL.stride) + 1);

  return (
    <section className="separate" aria-label="Separate this song">
      <h3>Separate this song</h3>
      {phase.kind === 'running' ? (
        <div role="status" aria-live="polite">
          <p>
            {phase.stage}
            {phase.total > 0 && ` · part ${phase.done} of ${phase.total}`}
            {phase.msPerSegment > 0 && phase.total > phase.done && ` · about ${mins(phase.msPerSegment * (phase.total - phase.done))} left`}
            {phase.backend && <span className="muted small"> ({phase.backend === 'webgpu' ? 'graphics card' : 'processor'})</span>}
          </p>
          <progress max={1} value={phase.total ? phase.done / phase.total : 0} aria-label="Separation progress" />
          <p className="muted small">You can keep working; the separation runs in the background. Closing the tab stops it.</p>
          <button className="btn" onClick={() => job?.cancel()}>
            Cancel separation
          </button>
        </div>
      ) : phase.kind === 'downloading' ? (
        <div role="status" aria-live="polite">
          <p>
            Downloading the model: {formatBytes(phase.loaded)} of {formatBytes(phase.total)}
          </p>
          <progress max={phase.total} value={phase.loaded} aria-label="Model download progress" />
          <button className="btn" onClick={() => abort?.abort()}>
            Cancel download
          </button>
        </div>
      ) : model === 'ready' ? (
        <>
          <p className="muted small">
            Splits the song into drums, bass, vocals and other with {MODEL.name}, on this device. {segments} parts of about 8 s
            each.
          </p>
          {device.warnings.map((w) => (
            <p key={w} className="warn-text small">
              {w}
            </p>
          ))}
          <div className="row-actions">
            <button className="btn primary" disabled={!!busy} onClick={() => void run()}>
              {hasSeparated ? 'Separate again' : 'Separate this song'}
            </button>
            <button
              className="btn ghost small"
              onClick={() => {
                if (confirm(`Delete the separation model (${formatBytes(MODEL.bytes)}) from this device? Stems you made stay.`)) void deleteModel().then(refresh);
              }}
            >
              Delete model
            </button>
          </div>
        </>
      ) : confirmDownload ? (
        <div className="confirm">
          <p>
            Download {MODEL.name} ({formatBytes(MODEL.bytes)}) from Hugging Face? It's downloaded once and kept on this device.
            Only the model is downloaded; your audio is never sent anywhere.
          </p>
          {device.warnings.map((w) => (
            <p key={w} className="warn-text small">
              {w}
            </p>
          ))}
          <div className="row-actions">
            <button className="btn primary" onClick={() => void startDownload()}>
              Download {formatBytes(MODEL.bytes)}
            </button>
            <button className="btn ghost" onClick={() => useSeparation.setState({ confirmDownload: false })}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="muted small">
            {haveStems ? 'Want drums, bass, vocals and other from the full mix too?' : 'No stems?'} CueSketch can split the song
            into drums, bass, vocals and other right here, on this device. It needs a one-time {formatBytes(MODEL.bytes)} model
            download and works best on a computer.
          </p>
          <button className="btn" disabled={model === 'unknown'} onClick={() => useSeparation.setState({ confirmDownload: true })}>
            Set up separation…
          </button>
        </>
      )}
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
