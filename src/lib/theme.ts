export type ThemePref = 'dark' | 'light' | 'auto';
export type ResolvedTheme = 'dark' | 'light';

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === 'auto') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return pref;
}

export function applyTheme(pref: ThemePref): void {
  const resolved = resolveTheme(pref);
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-pref', pref);
}
