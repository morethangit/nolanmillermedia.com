import { describe, expect, it } from 'vitest';
import { formatBytes, installPath, isIOS, isSafari } from './platform';

const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const macSafari = ipad;
const chrome =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const iosChrome =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1';

describe('platform detection', () => {
  it('detects iPhone and iPadOS-as-Mac', () => {
    expect(isIOS(iphone, 5)).toBe(true);
    expect(isIOS(ipad, 5)).toBe(true);
    expect(isIOS(macSafari, 0)).toBe(false);
  });
  it('tells Safari from Chrome', () => {
    expect(isSafari(macSafari)).toBe(true);
    expect(isSafari(chrome)).toBe(false);
    expect(isSafari(iosChrome)).toBe(false);
  });
  it('picks the install path', () => {
    const base = { maxTouchPoints: 0, standalone: false, hasPrompt: false };
    expect(installPath({ ...base, ua: iphone, standalone: true })).toBe('installed');
    expect(installPath({ ...base, ua: chrome, hasPrompt: true })).toBe('prompt');
    expect(installPath({ ...base, ua: iphone, maxTouchPoints: 5 })).toBe('ios-share');
    expect(installPath({ ...base, ua: iosChrome, maxTouchPoints: 5 })).toBe('ios-share'); // iOS browsers can all add to Home Screen
    expect(installPath({ ...base, ua: macSafari })).toBe('mac-safari');
    expect(installPath({ ...base, ua: chrome })).toBe('browser-menu');
  });
});

describe('formatBytes', () => {
  it('formats', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(85 * 1024 * 1024)).toBe('85.0 MB');
    expect(formatBytes(-1)).toBe('—');
  });
});
