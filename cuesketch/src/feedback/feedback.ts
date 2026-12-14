// Sending a bug report or idea to the app's owner. Only what the form shows goes: the person's words, an optional
// contact, and (if they leave it ticked) technical details. Never audio, never project files or song names.
import { engine } from '../audio/AudioEngine';
import { errors } from '../crash';
import { useStore } from '../store';

export type Kind = 'bug' | 'idea' | 'other';
export type Report = { kind: Kind; message: string; expected?: string; contact?: string; details?: Record<string, unknown>; website?: string };

const OUTBOX = 'cuesketch.feedbackOutbox';
const ENDPOINT = '/api/feedback';

/** What "technical details" contains. Shown to the person before sending. */
export async function diagnostics(): Promise<Record<string, unknown>> {
  const s = useStore.getState();
  const doc = s.doc;
  const p = s.project;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  return {
    version: __APP_VERSION__,
    browser: navigator.userAgent,
    screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
    installed: matchMedia('(display-mode: standalone)').matches,
    online: navigator.onLine,
    language: navigator.language,
    memoryGB: nav.deviceMemory ?? null,
    cores: navigator.hardwareConcurrency ?? null,
    isolated: crossOriginIsolated,
    storageMB: est?.usage != null ? Math.round(est.usage / 1e6) : null,
    project: doc
      ? {
          songs: doc.songs.length,
          seconds: Math.round(p?.audio.mix?.durationSec ?? 0),
          sections: p?.sections.length ?? 0,
          markers: p?.markers.length ?? 0,
          layers: p?.layers.length ?? 0,
          stems: p?.audio.stems.length ?? 0,
          palettes: p?.palettes.length ?? 0,
          analysed: !!p?.analysis,
          playback: engine.kind,
        }
      : null,
    selected: s.selected?.kind ?? null,
    lastError: s.error,
    recentErrors: errors()
      .slice(0, 5)
      .map((e) => ({ at: e.at, v: e.version, message: e.message, stack: e.stack?.split('\n').slice(0, 6).join('\n') })),
  };
}

async function post(r: Report): Promise<{ ok: true; id?: number } | { ok: false; error: string; retry: boolean }> {
  try {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) });
    const body = (await res.json().catch(() => ({}))) as { id?: number; error?: string };
    if (res.ok) return { ok: true, id: body.id };
    return { ok: false, error: body.error ?? `The server said ${res.status}.`, retry: res.status >= 500 };
  } catch {
    return { ok: false, error: 'No connection.', retry: true };
  }
}

const outbox = (): Report[] => {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX) ?? '[]') as Report[];
  } catch {
    return [];
  }
};
const setOutbox = (list: Report[]) => (list.length ? localStorage.setItem(OUTBOX, JSON.stringify(list.slice(-10))) : localStorage.removeItem(OUTBOX));
export const queued = () => outbox().length;

/** Send now; if there's no connection, keep it and send it when there is. */
export async function sendReport(r: Report): Promise<'sent' | 'queued' | { error: string }> {
  const res = await post(r);
  if (res.ok) return 'sent';
  if (res.retry) {
    setOutbox([...outbox(), r]);
    return 'queued';
  }
  return { error: res.error };
}

let flushing = false;
/** Send anything that waited for a connection. */
export async function flushOutbox() {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    const left: Report[] = [];
    for (const r of outbox()) {
      const res = await post(r);
      if (!res.ok && res.retry) left.push(r);
    }
    setOutbox(left);
  } finally {
    flushing = false;
  }
}

export function installOutbox() {
  addEventListener('online', () => void flushOutbox());
  setTimeout(() => void flushOutbox(), 5000);
}
