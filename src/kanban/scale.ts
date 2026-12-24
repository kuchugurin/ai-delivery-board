// The two scales of a chart in the costs: round sums at its side and days under it. Pure functions; the chart itself is CostsChart.tsx.
import type { Timeline } from '../domain/insights';
import { locale } from '../i18n';

/** Round sums above zero, up to the highest column: it takes all the height, and no room is lost over it. */
export function ticksOf(max: number): number[] {
  if (!(max > 0)) return [];
  // Steps grow at most 2.5 times, so there are always from two to five lines.
  const about = max / 5;
  const power = 10 ** Math.floor(Math.log10(about));
  const step = [1, 2, 5, 10].map((x) => x * power).find((x) => x >= about) ?? about;
  return Array.from({ length: Math.floor(max / step + 1e-9) }, (_, i) => (i + 1) * step);
}

/** Which columns have their day written under them: the last one, and as many before it as have room. */
export function named(count: number, wide: number, word = 64): number[] {
  const every = Math.max(1, Math.ceil((count * word) / Math.max(1, wide)));
  return Array.from({ length: count }, (_, i) => i).filter((i) => (count - 1 - i) % every === 0);
}

const DAY = 86_400_000;
const said = (day: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), { ...options, timeZone: 'UTC' }).format(day).replace('.', '');
const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/** What a column is about. `start`: its first day, YYYY-MM-DD. */
export function bucketName(step: Timeline['step'], start: string): string {
  const day = Date.parse(`${start}T00:00:00Z`);
  if (step === 'month') return said(day, { month: 'short', year: 'numeric' });
  return step === 'day' ? said(day, DATE) : `${said(day, DATE)} - ${said(day + 6 * DAY, DATE)}`;
}
/** The same under the column, where there is little room. */
export const bucketShort = (step: Timeline['step'], start: string): string => said(Date.parse(`${start}T00:00:00Z`), step === 'month' ? { month: 'short' } : DATE);
