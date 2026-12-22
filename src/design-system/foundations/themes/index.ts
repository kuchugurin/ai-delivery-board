// Theme foundation.
// Themes are expressed entirely through generated semantic token CSS:
//   - light semantics live in :root (theme.css)
//   - dark semantics override under [data-theme="dark"] (theme.dark.css)
// Switching themes only sets the data-theme attribute; no JS token values here.

export const THEMES = ['light', 'dark'] as const;
export type ThemeName = (typeof THEMES)[number];
export const DEFAULT_THEME: ThemeName = 'light';

export function applyTheme(theme: ThemeName, el: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null): void {
  if (el) el.dataset.theme = theme;
}

export function nextTheme(theme: ThemeName): ThemeName {
  return theme === 'light' ? 'dark' : 'light';
}
