// The cost of a card in a word or two, for the table of its facts: what it has cost, and what such a task usually does. The whole of it is in EconomicsBlock.
import type { SavedForecast } from '../domain/board';
import { formatTokens, formatUsd, formatUsdAbout, formatUsdRange, totalTokens } from '../domain/economics';
import type { CardEconomics } from '../domain/economics';
import { t } from '../i18n';

/** The estimate was set or changed after the work had started: a second opinion next to the forecast that is kept. */
export const newEstimate = (data: CardEconomics): boolean => data.forecast.some((f) => f.basis === 'manual') && !(data.saved?.basis === 'manual' && data.saved.tokens.about === data.estimate_tokens);

/** The middle half of the cards behind a kept forecast; `null` for an estimate set by hand. In money, when both the forecast and the work have a price. */
export const rangeOf = (saved: SavedForecast, money: boolean): string | null =>
  saved.usd && money ? formatUsdRange(saved.usd.low, saved.usd.high) : saved.tokens.low !== null && saved.tokens.high !== null ? `${formatTokens(saved.tokens.low)} - ${formatTokens(saved.tokens.high)}` : null;

/** `expected`: what was usual when the work began, or what is expected now; `null` when nobody can say. */
export function costsInShort(data: CardEconomics): { readonly spent: string | null; readonly expected: { readonly name: string; readonly value: string } | null } {
  const tokens = totalTokens(data.actual.tokens);
  const inTokens = (n: number) => `${formatTokens(n)} ${t('tokens', 'токенов')}`;
  const spent = tokens === 0 ? null : data.actual.unpriced ? inTokens(tokens) : formatUsd(data.actual.api_usd);
  const usually = (value: string) => ({ spent, expected: { name: t('Usually', 'Обычно'), value } });
  const roughly = (usd: number | null, whole: number) => ({ spent, expected: { name: t('Forecast', 'Прогноз'), value: `${t('about', 'около')} ${usd === null ? inTokens(whole) : formatUsdAbout(usd)}` } });
  if (data.saved && !newEstimate(data)) {
    const money = data.saved.usd !== null && !data.actual.unpriced;
    const range = rangeOf(data.saved, money);
    return range === null ? roughly(money ? (data.saved.usd?.about ?? null) : null, data.saved.tokens.about) : usually(money ? range : `${range} ${t('tokens', 'токенов')}`);
  }
  const [first] = data.forecast;
  if (first === undefined) return { spent, expected: null };
  // Agents differ in price: from the cheapest of them to the dearest. Each has its own line where the costs unfold.
  const ends = data.forecast.flatMap((f) => (f.low_usd === null || f.high_usd === null ? [] : [f.low_usd, f.high_usd]));
  const range = ends.length === 0 ? null : formatUsdRange(Math.min(...ends), Math.max(...ends));
  return range === null ? roughly(first.api_usd, totalTokens(first.tokens)) : usually(range);
}
