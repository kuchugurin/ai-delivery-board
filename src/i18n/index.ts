// Two languages, one call: `t('English', 'Русский')`. Both texts sit next to each other in the code, so neither can
// be forgotten and there is no key catalogue to keep in step.
//
// WHICH LANGUAGE is decided by a resolver, not by a parameter: the page answers with the language chosen in the header,
// the server with the language of the request it is serving (AsyncLocalStorage in server/api.ts). The rules module is
// shared by both, so it cannot know who is asking. Call `t` when the text is needed, never at module load: a constant
// computed at import would freeze in the default language.

export const LANGS = ['en', 'ru'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'en';

let resolve: () => Lang = () => DEFAULT_LANG;

export function setLangResolver(next: () => Lang): void {
  resolve = next;
}

export const lang = (): Lang => resolve();
export const locale = (): string => (lang() === 'ru' ? 'ru-RU' : 'en-GB');

export const t = (en: string, ru: string): string => (lang() === 'ru' ? ru : en);

/** A count with its word: `count(3, ['card', 'cards'], ['карточка', 'карточки', 'карточек'])`. */
export function count(n: number, en: readonly [string, string], ru: readonly [string, string, string]): string {
  return `${n} ${word(n, en, ru)}`;
}

/** The word alone, in the form the count needs. */
export function word(n: number, en: readonly [string, string], ru: readonly [string, string, string]): string {
  if (lang() !== 'ru') return n === 1 ? en[0] : en[1];
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return ru[0];
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? ru[1] : ru[2];
}

/** The language of an `Accept-Language` header: the first one we speak, else the default. */
export function langOfHeader(header: string | undefined): Lang {
  for (const part of (header ?? '').split(',')) {
    const tag = part.trim().slice(0, 2).toLowerCase();
    if ((LANGS as readonly string[]).includes(tag)) return tag as Lang;
  }
  return DEFAULT_LANG;
}
