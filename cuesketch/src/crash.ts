// Crash safety: an error log kept on the device, and a breadcrumb for work that might take the page down
// (decoding or analysing a song). If the page dies mid-way (iOS kills tabs that run out of memory), the next
// launch sees the breadcrumb and skips that step instead of crashing again.

const LOG = 'cuesketch.errors';
const INFLIGHT = 'cuesketch.inflight';

export type LoggedError = { at: string; version: string; message: string; stack?: string };

export function logError(message: string, stack?: string) {
  try {
    const list = errors();
    list.unshift({ at: new Date().toISOString(), version: __APP_VERSION__, message: message.slice(0, 500), stack: stack?.slice(0, 2000) });
    localStorage.setItem(LOG, JSON.stringify(list.slice(0, 10)));
  } catch {
    /* storage full or unavailable */
  }
}

export function errors(): LoggedError[] {
  try {
    return (JSON.parse(localStorage.getItem(LOG) ?? '[]') as LoggedError[]) ?? [];
  } catch {
    return [];
  }
}

export function clearErrors() {
  localStorage.removeItem(LOG);
}

export function errorReport(): string {
  return [
    `CueSketch ${__APP_VERSION__}`,
    navigator.userAgent,
    `${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
    '',
    ...errors().map((e) => `${e.at} (v${e.version}) ${e.message}\n${e.stack ?? ''}`),
  ].join('\n');
}

/** Mark the start (tag) or end (null) of risky work. */
export function setInflight(tag: string | null) {
  try {
    if (tag) localStorage.setItem(INFLIGHT, tag);
    else localStorage.removeItem(INFLIGHT);
  } catch {
    /* ignore */
  }
}

/** The work that was running when the page last died, if any. Clears it. */
export function takeInflight(): string | null {
  const v = localStorage.getItem(INFLIGHT);
  localStorage.removeItem(INFLIGHT);
  return v;
}

export function installErrorLog() {
  // A normal close or navigation is not a crash.
  addEventListener('pagehide', () => setInflight(null));
  addEventListener('error', (e) => logError(e.message || 'Script error', (e.error as Error | undefined)?.stack));
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason as Error | string | undefined;
    logError(typeof r === 'string' ? r : (r?.message ?? 'Unhandled rejection'), typeof r === 'object' ? r?.stack : undefined);
  });
}
