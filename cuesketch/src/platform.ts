// Pure helpers about the device, kept free of globals so they can be unit-tested.

export type InstallPath =
  | 'installed' // already running as a Home Screen / desktop app
  | 'prompt' // the browser handed us beforeinstallprompt (Chromium)
  | 'ios-share' // iPhone/iPad Safari: Share → Add to Home Screen
  | 'mac-safari' // Safari on macOS: File → Add to Dock
  | 'browser-menu'; // anything else: use the browser's own menu

export type PlatformInfo = { ua: string; maxTouchPoints: number; standalone: boolean; hasPrompt: boolean };

export function isIOS(ua: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS reports itself as a Mac; touch support gives it away.
  return /Macintosh/.test(ua) && maxTouchPoints > 1;
}

export function isSafari(ua: string): boolean {
  return /Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|EdgiOS\/|Edg\//.test(ua);
}

export function installPath(p: PlatformInfo): InstallPath {
  if (p.standalone) return 'installed';
  if (p.hasPrompt) return 'prompt';
  if (isIOS(p.ua, p.maxTouchPoints)) return 'ios-share';
  if (isSafari(p.ua)) return 'mac-safari';
  return 'browser-menu';
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
