// The projects on one scale: which of them come first, and which are folded into one row. Pure. Whatever needs a person is seen without looking for it; what goes by itself takes one line.
import type { DateAhead, ProjectDates } from '../../domain/dates.ts';
import { t } from '../../i18n/index.ts';
import { verdictOf } from './verdict.ts';
import type { Verdict } from './verdict.ts';
import { dayLong } from './words.ts';

export interface AcrossLine {
  readonly project: string;
  readonly near: DateAhead;
  readonly later: readonly DateAhead[];
  readonly waits: number;
  readonly verdict: Verdict | null;
  /** This date or a later one will not hold. */
  readonly isLate: boolean;
}
export interface Across {
  /** One under another: what is late, what waits for the person, then by the nearest date. */
  readonly shown: readonly AcrossLine[];
  /** Ready in time, and nothing waits: one row. */
  readonly going: readonly AcrossLine[];
  /** Nothing can be said of them yet: one row more. */
  readonly silent: readonly AcrossLine[];
}

/** With more projects than this, those that go by themselves are folded. */
const MANY = 10;

/** Of a milestone that is not on a page of its own project: there is no button beside it. */
const wordOf = (d: DateAhead, today: string, lead: boolean): Verdict | null =>
  verdictOf(d, d.standing, d.forecast ?? undefined, today, lead) ??
  (d.standing === 'accepted' ? { text: t('all accepted', 'всё принято'), tone: 'waits', hint: t('Only a word is missing: whether the milestone is reached', 'Осталось сказать, пройдена ли точка'), needsHelp: false } : null);

function lineOf({ project, dates, waits, lead }: ProjectDates, today: string): AcrossLine | null {
  const [near, ...later] = dates;
  if (near === undefined) return null;
  const [own, trouble] = [wordOf(near, today, lead), later.find((d) => d.forecast?.late)];
  const isOwnLate = own?.tone === 'late';
  if (trouble === undefined || isOwnLate) return { project, near, later, waits, verdict: own, isLate: isOwnLate };
  // The nearest date holds, and one after it does not: that is said instead, or nobody would learn of it here.
  const hint = `${trouble.title}, ${dayLong(trouble.due, today)}: ${wordOf(trouble, today, lead)?.text ?? ''}`;
  return { project, near, later, waits, verdict: { text: t('a later date is late', 'дальше не успеваем'), tone: 'late', hint, needsHelp: true }, isLate: true };
}

const rank = (x: AcrossLine): number => (x.isLate ? 0 : x.waits > 0 ? 1 : 2);
const byDate = (a: AcrossLine, b: AcrossLine): number => (a.near.due === b.near.due ? a.project.localeCompare(b.project) : a.near.due < b.near.due ? -1 : 1);
/** The words of a project and of all its dates are looked through. */
const has = (x: AcrossLine, words: string): boolean => [x.project, x.near.title, ...x.later.map((d) => d.title)].join('\n').toLowerCase().includes(words);

export function acrossOf(all: readonly ProjectDates[], today: string, query: string): Across {
  const words = query.trim().toLowerCase();
  const lines = all.flatMap((x) => lineOf(x, today) ?? []).filter((x) => words === '' || has(x, words)).sort((a, b) => rank(a) - rank(b) || byDate(a, b));
  if (words !== '' || lines.length <= MANY) return { shown: lines, going: [], silent: [] };
  const isCalm = (x: AcrossLine) => rank(x) === 2 && x.verdict?.tone === 'calm';
  const going = lines.filter((x) => isCalm(x) && x.near.forecast?.safe);
  const silent = lines.filter((x) => isCalm(x) && !x.near.forecast?.safe);
  // One row in place of one row says less.
  const folds = [going, silent].filter((x) => x.length > 1);
  return { shown: lines.filter((x) => !folds.some((f) => f.includes(x))), going: going.length > 1 ? going : [], silent: silent.length > 1 ? silent : [] };
}
