// Live device/app state (service worker, install, storage, network) as a tiny
// external store. Zustand arrives with the project store in Phase 1–2; this
// state is outside the project and does not need undo.
import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

type BeforeInstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type SwState = 'unsupported' | 'registering' | 'active' | 'offline-ready' | 'update-ready' | 'error';

export type DeviceState = {
  sw: SwState;
  online: boolean;
  standalone: boolean;
  isolated: boolean;
  installPrompt: BeforeInstallPromptEvent | null;
  storage: { usage: number; quota: number; persisted: boolean | null } | null;
};

let state: DeviceState = {
  sw: 'serviceWorker' in navigator ? 'registering' : 'unsupported',
  online: navigator.onLine,
  standalone: isStandalone(),
  isolated: globalThis.crossOriginIsolated === true,
  installPrompt: null,
  storage: null,
};
const listeners = new Set<() => void>();
function set(patch: Partial<DeviceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useDevice(): DeviceState {
  return useSyncExternalStore(subscribe, () => state);
}

function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
export function applyUpdate() {
  void updateSW?.(true);
}

export async function refreshStorage() {
  if (!navigator.storage?.estimate) return;
  const [est, persisted] = await Promise.all([
    navigator.storage.estimate(),
    navigator.storage.persisted?.() ?? Promise.resolve(null),
  ]);
  set({ storage: { usage: est.usage ?? 0, quota: est.quota ?? 0, persisted } });
}

/** Ask the browser not to evict our data. Safari decides on its own; Chrome grants it to installed apps. */
export async function requestPersist(): Promise<boolean> {
  const ok = (await navigator.storage?.persist?.()) ?? false;
  await refreshStorage();
  return ok;
}

export async function install(): Promise<void> {
  const p = state.installPrompt;
  if (!p) return;
  await p.prompt();
  await p.userChoice;
  set({ installPrompt: null });
}

export function initDevice() {
  if ('serviceWorker' in navigator) {
    updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_url, reg) {
        if (reg?.active) set({ sw: 'active' });
        if (!reg) return;
        // Installed apps (iPhone especially) resume from the background instead of relaunching, which is
        // the only time the browser checks for a new version on its own. Also check on return and hourly.
        let last = Date.now();
        const check = () => {
          if (!navigator.onLine || Date.now() - last < 60_000) return;
          last = Date.now();
          void reg.update().catch(() => {});
        };
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
        setInterval(check, 60 * 60_000);
      },
      onOfflineReady: () => set({ sw: 'offline-ready' }),
      onNeedRefresh: () => set({ sw: 'update-ready' }),
      onRegisterError: () => set({ sw: 'error' }),
    });
    void navigator.serviceWorker.ready.then(() => {
      if (state.sw === 'registering') set({ sw: 'active' });
    });
  }
  addEventListener('online', () => set({ online: true }));
  addEventListener('offline', () => set({ online: false }));
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own Install button instead of the mini-infobar
    set({ installPrompt: e as BeforeInstallPromptEvent });
  });
  addEventListener('appinstalled', () => set({ installPrompt: null, standalone: true }));
  matchMedia('(display-mode: standalone)').addEventListener('change', () => set({ standalone: isStandalone() }));
  // Ask once at launch: installed apps are usually granted, and it is harmless when refused.
  void requestPersist();
}
