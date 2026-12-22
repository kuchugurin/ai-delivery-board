// The theme is a convenience of one viewer, not data: localStorage is fine here, and without it the system theme is used.
import { THEMES } from '../design-system';
import type { ThemeName } from '../design-system';

const KEY = 'kanban-theme';

export function storedTheme(): ThemeName {
  try {
    const saved = localStorage.getItem(KEY);
    if ((THEMES as readonly string[]).includes(saved ?? '')) return saved as ThemeName;
  } catch {
    /* storage is not available */
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function rememberTheme(theme: ThemeName): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* storage is not available */
  }
}
