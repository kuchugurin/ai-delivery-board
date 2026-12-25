// The time the costs are looked at, and the time it is compared with: so many days up to today, a span of the calendar from its first day up to today,
// or all the time. A span is compared with as many days of the one before it, so that a quarter which has just begun does not stand beside a whole one.
// Pure functions of days as text, YYYY-MM-DD: such a day has no zone.
import { plus } from './insights.ts';
import type { Between } from './insights.ts';

export const SPANS = ['month', 'quarter', 'half', 'year'] as const;
export type Span = (typeof SPANS)[number];
export const MONTHS_IN: Readonly<Record<Span, number>> = { month: 1, quarter: 3, half: 6, year: 12 };
export const ROLLING: readonly number[] = [7, 30, 90, 365];
/** What a person may choose; `0` is all the time. */
export const PERIODS = ['7', '30', ...SPANS, '0'] as const;
export type Asked = (typeof PERIODS)[number];

export interface Period extends Between {
  /** As it was asked for. */
  readonly id: string;
  readonly was: Between | null;
}

export const lengthOf = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
export const isIn = ({ from, to }: Between, day: string): boolean => day >= from && day <= to;

/** The first day of a month that is so many months away. */
const monthsFrom = (first: string, n: number): string => new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
export const spanOf = (day: string, span: Span): string => monthsFrom(day, -((Number(day.slice(5, 7)) - 1) % MONTHS_IN[span]));
export const spanFrom = (start: string, span: Span, n: number): string => monthsFrom(start, n * MONTHS_IN[span]);

/** So many days up to this one, beside as many before them. */
export const lastDays = (days: number, to: string): Period => ({ id: String(days), from: plus(to, 1 - days), to, was: { from: plus(to, 1 - 2 * days), to: plus(to, -days) } });

/** `first`: the first day of all the work, for all the time. */
export function periodOf(asked: string, to: string, first: string | null): Period {
  const days = ROLLING.find((n) => String(n) === asked);
  if (days !== undefined) return lastDays(days, to);
  const span = SPANS.find((x) => x === asked);
  if (span === undefined) return { id: '0', from: first ?? to, to, was: null };
  const from = spanOf(to, span);
  const before = spanFrom(from, span, -1);
  return { id: asked, from, to, was: { from: before, to: [plus(before, lengthOf(from, to) - 1), plus(from, -1)].sort()[0] as string } };
}

/** Whether the work filled this time: it had begun before it, or in the first tenth of it. Whatever comes after a time half empty looks like growth. */
export const isFilled = ({ from, to }: Between, first: string | null): boolean => first !== null && first <= plus(from, Math.max(1, Math.floor(lengthOf(from, to) / 10)));
/** The time to compare with, if the work filled it. */
export const comparedWith = ({ was }: Period, first: string | null): Between | null => (was !== null && isFilled(was, first) ? was : null);
