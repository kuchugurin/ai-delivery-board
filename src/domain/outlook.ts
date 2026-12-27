// When the open cards of the milestones will be accepted, if cards go on being accepted as in the last three weeks. Pure: no clock, no dice.
// Every coming day is taken to be like one of the days of those weeks, each as likely as the other; the chance is counted exactly.
//
// It speaks of the next cards, whichever they are, because that is what it was tried on: on two real boards the work was ready by the likely day in about
// half of the tries and by the safe one in about four of five. For the named cards of a milestone there is no such trial yet. That is why the page
// says "at this pace" and not "will be ready", and shows no percents.
import { acceptancesOf, acceptedAt, goesOn, isAccepted, pauseOn } from './board.ts';
import type { Board, Card, Milestone, Pause } from './board.ts';
import { dayPlus, daysTo, inOrder, isMoment, numberOf, partsOf, standingOf } from './timeline.ts';

/** Whole days before today that make the pace. Three weeks: three weekends are in it, as in life. */
export const PACE_DAYS = 21;
/** Days since the first acceptance before anything is said. */
export const OLD_ENOUGH = 14;
/** On so many different days of the three weeks something has to be accepted: 27 cards in one evening are one event, not 27. */
export const LEAST_DAYS = 3;
/** Days ahead: three times the time the pace is taken from. */
export const FURTHEST = 63;
export const LIKELY = 0.5;
/** Nine in ten by the count come out as about eight in ten in life: the pace itself changes, and the count does not know it. */
export const SAFE = 0.9;

/** Why there is no day: nothing is open, the board is young, accepted on too few days, further than FURTHEST. */
export type NoDay = 'nothing_open' | 'young' | 'few' | 'far';
/** Days from today, 1 is tomorrow. `why`: why `safe`, or both, are null. */
export interface Outlook {
  readonly likely: number | null;
  readonly safe: number | null;
  readonly why: NoDay | null;
}

const none = (why: NoDay): Outlook => ({ likely: null, safe: null, why });

/**
 * `accepted`: YYYY-MM-DD of every acceptance that counts, one entry a card, in any order. `open`: the open cards of each milestone that goes on, in the
 * order of their dates. The cards of the earlier ones come first: the third milestone waits for the cards of all three. `since`: the day of the very first
 * acceptance, where that card has been sent back since and is not among `accepted`: a board does not get younger by that.
 */
export function outlookOf(accepted: readonly string[], today: string, open: readonly number[], since?: string): Outlook[] {
  const now = numberOf(today);
  const days = accepted.map(numberOf).filter((d) => d < now); // today is not over
  const first = [...days, ...(since === undefined ? [] : [numberOf(since)])].reduce((a, b) => Math.min(a, b), now);
  // The day of the first acceptance is left out: it has a card by definition, and a young board would look faster than it is.
  const from = Math.max(first + 1, now - PACE_DAYS);
  const pace = Array.from({ length: Math.max(0, now - from) }, (_, i) => days.filter((d) => d === from + i).length);
  const silent: NoDay | null = now - first < OLD_ENOUGH ? 'young' : pace.filter((n) => n > 0).length < LEAST_DAYS ? 'few' : null;
  if (silent) return open.map((n) => none(n > 0 ? silent : 'nothing_open'));

  let all = 0;
  const needed = open.map((n) => (all += n)); // how many cards have to be accepted for each milestone
  const found: { likely: number | null; safe: number | null }[] = open.map(() => ({ likely: null, safe: null }));
  let chance: number[] = Array.from({ length: all + 1 }, (_, n) => (n === 0 ? 1 : 0)); // chance[n]: so many cards are accepted by this day; the last: all or more
  for (let day = 1; day <= FURTHEST; day++) {
    const next = Array.from({ length: all + 1 }, () => 0);
    chance.forEach((p, n) => { for (const more of pace) next[Math.min(all, n + more)] += p / pace.length; });
    chance = next;
    found.forEach((x, i) => {
      const ready = chance.slice(needed[i]).reduce((a, b) => a + b, 0) + 1e-9; // 0.4999999999 is a half
      if (ready >= LIKELY) x.likely ??= day;
      if (ready >= SAFE) x.safe ??= day;
    });
  }
  return found.map((x, i) => (open[i] > 0 ? { ...x, why: x.safe === null ? 'far' : null } : none('nothing_open')));
}

/** Late is said only when twice the pace would not make it either. `left`: days from today to the date, 0 on the day itself, which still counts. */
export const isLate = ({ likely, why }: Outlook, left: number): boolean => left < 0 || (likely ?? (why === 'far' ? FURTHEST + 1 : 0)) > 2 * (left + 1);

// ---------------------------------------------------------------------------------------------- for a board

/** Why a milestone has no day, besides what the count itself says: the project stands still, or will and nobody knows until when; all that is left waits for the human. */
export type NoForecast = NoDay | 'paused' | 'handed_over';
export interface Forecast {
  /** As likely as not by this day; to be safe, by the second one. `null`: `why` says why not. */
  readonly likely: string | null;
  readonly safe: string | null;
  readonly why: NoForecast | null;
  /** The date has passed, or even twice the pace would not make it. */
  readonly late: boolean;
}

/** Days of a pause strictly between two days. */
function pausedBetween(pauses: readonly Pause[], from: string, to: string): number {
  return pauses.reduce((sum, p) => {
    const first = p.from > from ? p.from : dayPlus(from, 1);
    const last = p.to !== undefined && p.to < to ? p.to : dayPlus(to, -1);
    return sum + Math.max(0, daysTo(first, last) + 1);
  }, 0);
}

/** The n-th day after this one on which the project goes on; `null` when nobody can say: a pause without an end is in the way. */
function dayAhead(pauses: readonly Pause[], today: string, n: number): string | null {
  // The usual case: no pause lies ahead, and there is nothing to walk around day by day.
  if (!pauses.some((p) => p.to === undefined || p.to > today)) return dayPlus(today, n);
  let day = today;
  for (let left = n; left > 0; ) {
    day = dayPlus(day, 1);
    const pause = pauses.find((p) => p.from <= day && (p.to === undefined || day <= p.to));
    if (!pause) left -= 1;
    else if (pause.to === undefined) return null;
    else day = pause.to;
  }
  return day;
}

/**
 * When the milestones that go on will be ready, by their ids. The pace is made by the cards of milestones, and by those accepted before there were
 * any: a card outside of them brings no milestone nearer, and one that was sent back is work that is left. A pause is cut out of the calendar on both
 * sides of today. Milestones of one day share one count.
 */
export function forecastsOf(board: Board, today: string): ReadonlyMap<string, Forecast> {
  const line = board.timeline;
  const parts = partsOf(board);
  const going = inOrder((line?.milestones ?? []).filter(goesOn));
  if (!line || going.length === 0) return new Map();
  const { pauses } = line;
  const none = (m: Milestone, why: NoForecast): Forecast => ({ likely: null, safe: null, why, late: m.due < today && why !== 'paused' });
  const pause = pauseOn(board, today);
  if (line.cancelled || (pause && pause.to === undefined)) return new Map(going.map((m) => [m.id, none(m, 'paused')]));

  const begun = Math.min(...line.milestones.map((m) => Date.parse(m.created_at)).filter((at) => !Number.isNaN(at)));
  /** The days that count, and what is left of them without the pauses. */
  const daysThat = (card: Card, moments: readonly string[]) =>
    moments.filter((at) => isMoment(at) && (card.milestone || Date.parse(at) < begun)).map((at) => at.slice(0, 10)).map((day) => (day < today ? dayPlus(day, pausedBetween(pauses, day, today)) : day));
  const accepted = [...board.cards, ...board.archive].flatMap((card) => (isAccepted(card.stage) ? daysThat(card, [acceptedAt(card)].filter((at) => at !== null)) : []));
  const [since] = [...board.cards, ...board.archive, ...board.trash].flatMap((card) => daysThat(card, acceptancesOf(card))).sort();
  const days = [...new Set(going.map((m) => m.due))];
  const open = days.map((due) => going.filter((m) => m.due === due).reduce((n, m) => n + (parts.get(m.id)?.open.length ?? 0), 0));
  const said = outlookOf(accepted, today, open, since);
  /** From this day on nobody knows when the project goes on. */
  const stops = pauses.find((p) => p.to === undefined)?.from;
  return new Map(
    going.map((m) => {
      const it = said[days.indexOf(m.due)] as Outlook;
      const standing = standingOf(m, parts.get(m.id));
      if (standing === 'empty') return [m.id, none(m, 'nothing_open')];
      // Everything is accepted and only the word of the human is missing: whatever the day is, the work was not late.
      if (standing === 'accepted') return [m.id, { ...none(m, 'nothing_open'), late: false }];
      if (standing === 'handed_over') return [m.id, none(m, 'handed_over')];
      const left = m.due < today ? -1 : daysTo(today, m.due) - pausedBetween(pauses, today, dayPlus(m.due, 1));
      const [likely, safe] = [it.likely, it.safe].map((n) => (n === null ? null : dayAhead(pauses, today, n))) as [string | null, string | null];
      // The count has a day, and the pause does not let it come.
      const isStopped = (it.likely !== null && likely === null) || (it.safe !== null && safe === null);
      // How many days are left to a date behind such a pause nobody knows, so nobody can say that they are too few.
      const late = stops !== undefined && m.due >= stops ? m.due < today : isLate(it, left);
      return [m.id, { likely, safe, why: isStopped ? 'paused' : it.why, late }];
    }),
  );
}
