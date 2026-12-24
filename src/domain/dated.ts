// What holds from a day on, like a price. A DAY THAT HAS A PRICE KEEPS IT: a new one begins today or later, and what was counted before stays as it
// was. Earlier it may begin only where there was no price at all. Pure functions: the board on this computer and a board on a server count alike.

/** `since`: YYYY-MM-DD; '' is always. */
export interface Dated<T> {
  readonly since: string;
  readonly value: T;
}
/** The last one first. */
export type History<T> = readonly Dated<T>[];
export const onDay = <T>(list: History<T> | undefined, day: string): Dated<T> | undefined => list?.find((x) => x.since <= day);
/** Later than any day: what holds now, or will. */
export const LATEST = '9999-12-31';

/**
 * The day a new line begins on. `asked`: `null` is "as usual": always, if there was no price, and today, if there was one. `first`: the first day
 * that has a price; `null`: no day has. Returns `null` for a day that has a price already: it stays.
 */
export function beginOf(asked: string | null, today: string, first: string | null): string | null {
  if (first === null) return asked ?? '';
  const since = asked ?? today;
  return since >= today || since < first ? since : null;
}
