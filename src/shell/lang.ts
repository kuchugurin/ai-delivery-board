// The page language: chosen in the header, remembered in this browser, the browser's own language the first time.
import { DEFAULT_LANG, LANGS, langOfHeader } from '../i18n';
import type { Lang } from '../i18n';

const KEY = 'kanban-lang';

export function storedLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if ((LANGS as readonly string[]).includes(saved ?? '')) return saved as Lang;
  } catch {
    /* storage is not available */
  }
  return typeof navigator === 'undefined' ? DEFAULT_LANG : langOfHeader(navigator.languages?.join(','));
}

export function rememberLang(lang: Lang): void {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* a convenience, not data */
  }
}
