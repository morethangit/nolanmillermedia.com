import { useEffect, useState } from 'react';

export type Theme = 'dark' | 'light';
const KEY = 'cuesketch.theme';

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0d0f14' : '#f4f5f8');
}

// Dark by default for booth use, whatever the OS says.
const initial: Theme = localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
apply(initial);

export function useTheme(): [Theme, (t: Theme) => void] {
  const [t, setT] = useState<Theme>(() => (localStorage.getItem(KEY) === "light" ? "light" : "dark"));
  useEffect(() => {
    apply(t);
    localStorage.setItem(KEY, t);
  }, [t]);
  return [t, setT];
}
