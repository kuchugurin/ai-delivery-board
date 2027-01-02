// When the open cards of the milestones will be accepted, if cards go on being accepted as in the last three weeks. Pure: no clock, no dice.
// Every coming day is taken to be like one of the days of those weeks, each as likely as the other; the chance is counted exactly.
//
// It speaks of the next cards, whichever they are, because that is what it was tried on: on two real boards the work was ready by the likely day in about
// half of the tries and by the safe one in about four of five. For the named cards of a milestone there is no such trial yet. That is why the page
// says "at this pace" and not "will be ready", and shows no percents.
import { acceptancesOf, acceptedAt, goesOn, isAccepted, milestoneOf, pauseOn } from './board.ts';
import type { Board, Card, Milestone, Pause } from './board.ts';
import { dayPlus, daysTo, inOrder, inTurn, isBegun, isMoment, numberOf, partsOf, standingOf, stretchesOf, waitsForHuman } from './timeline.ts';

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
    let sum = 0;
    const orMore = chance.map(() => 0); // orMore[n]: the chance that so many cards are accepted, or more
    for (let n = all; n >= 0; n--) orMore[n] = sum += chance[n] as number;
    found.forEach((x, i) => {
      const ready = (orMore[needed[i] as number] as number) + 1e-9; // 0.4999999999 is a half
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
 * The days that make the pace: of the cards of milestones, and of those accepted before there were any. A card outside of them brings no milestone nearer,
 * and one that was sent back is work that is left. The days of a pause are cut out.
 */
function paceOf(board: Board, today: string): { readonly accepted: readonly string[]; readonly since: string | undefined } {
  const { milestones = [], pauses = [] } = board.timeline ?? {};
  const begun = Math.min(...milestones.map((m) => Date.parse(m.created_at)).filter((at) => !Number.isNaN(at)));
  /** The days that count, and what is left of them without the pauses. */
  const daysThat = (card: Card, moments: readonly string[]) =>
    moments.filter((at) => isMoment(at) && (card.milestone || Date.parse(at) < begun)).map((at) => at.slice(0, 10)).map((day) => (day < today ? dayPlus(day, pausedBetween(pauses, day, today)) : day));
  const accepted = [...board.cards, ...board.archive].flatMap((card) => (isAccepted(card.stage) ? daysThat(card, [acceptedAt(card)].filter((at) => at !== null)) : []));
  const [since] = [...board.cards, ...board.archive, ...board.trash].flatMap((card) => daysThat(card, acceptancesOf(card))).sort();
  return { accepted, since };
}

/** When the milestones that go on will be ready, by their ids. A pause is cut out of the calendar on both sides of today. Milestones of one day share one count. */
export function forecastsOf(board: Board, today: string): ReadonlyMap<string, Forecast> {
  const line = board.timeline;
  const parts = partsOf(board);
  const going = inOrder((line?.milestones ?? []).filter(goesOn));
  if (!line || going.length === 0) return new Map();
  const { pauses } = line;
  const none = (m: Milestone, why: NoForecast): Forecast => ({ likely: null, safe: null, why, late: m.due < today && why !== 'paused' });
  const pause = pauseOn(board, today);
  if (line.cancelled || (pause && pause.to === undefined)) return new Map(going.map((m) => [m.id, none(m, 'paused')]));

  const { accepted, since } = paceOf(board, today);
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

// ---------------------------------------------------------------------------------------------- for every card

/** Where a card stands on the scale before its work is accepted. Nobody has written it: it is counted anew from the queue and the pace every time it is looked at. */
export type Laid =
  /** As likely as not it is accepted on the day `to`; to be safe, on `safe`, which may be further than the count goes. */
  | { readonly kind: 'pace'; readonly from: string; readonly to: string; readonly safe: string | null; readonly late: boolean }
  /** There is no pace yet: the cards share the days up to the date, and that is no forecast. */
  | { readonly kind: 'even'; readonly from: string; readonly to: string; readonly late: boolean }
  /** Further than FURTHEST. */
  | { readonly kind: 'far'; readonly late: boolean };

/** So many days a card takes from its first stage to its acceptance, where none has been accepted yet. */
const USUAL = 3;
function usualOf(board: Board): number {
  const all = [...board.cards, ...board.archive].flatMap((card) => {
    const [from, to] = [stretchesOf(card)[0]?.from, isAccepted(card.stage) ? acceptedAt(card) : null];
    return from === undefined || to === null || !isMoment(to) ? [] : [Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)];
  });
  return Math.max(1, all.sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? USUAL);
}

/**
 * The days of every open card, by its id. The same count as that of the milestones, only that its step is one card: by what day the first one is accepted, the
 * second, the third. So the last card of a milestone ends on the day the forecast names for the milestone itself. The nearest date goes first, inside of it the
 * queue of the board, and the cards of no milestone after all of them.
 *
 * What a person has planned stays where it is and takes the nearest step of its milestone; the others stand around it. Work that waits for the human takes its
 * step too, and is not drawn ahead: it is done. `late`: it ends after the date of its milestone.
 */
export function layoutOf(board: Board, today: string): ReadonlyMap<string, Laid> {
  const out = new Map<string, Laid>();
  const { timeline: line } = board;
  const pause = pauseOn(board, today);
  if (!line || line.cancelled || (pause && pause.to === undefined)) return out;
  const { pauses } = line;
  const parts = partsOf(board);
  const going = inOrder(line.milestones.filter(goesOn));
  const groups: { readonly due: string | undefined; readonly cards: readonly Card[] }[] = [...new Set(going.map((m) => m.due))].map((due) => ({
    due,
    cards: going.filter((m) => m.due === due).flatMap((m) => inTurn(parts.get(m.id)?.open ?? [])),
  }));
  groups.push({ due: undefined, cards: inTurn(board.cards.filter((c) => !isAccepted(c.stage) && !milestoneOf(board, c.milestone))) });
  const count = groups.reduce((n, g) => n + g.cards.length, 0);
  if (count === 0) return out;

  /** The n-th day of work from today on, today is 0; `null`: behind a pause nobody knows the end of. */
  const workday = (n: number): string | null => (pause ? dayAhead(pauses, today, n + 1) : n === 0 ? today : dayAhead(pauses, today, n));
  const isPlanned = (c: Card): boolean => c.planned !== undefined && !waitsForHuman(c.stage);
  const { accepted, since } = paceOf(board, today);
  const said = outlookOf(accepted, today, Array.from({ length: count }, () => 1), since);

  if (said[0]?.why === 'young' || said[0]?.why === 'few') {
    let start = 0;
    for (const { due, cards } of groups) {
      if (due === undefined) continue; // up to no date nothing can be shared
      const end = due < today ? 0 : daysTo(today, due) + 1 - pausedBetween(pauses, dayPlus(today, -1), dayPlus(due, 1));
      const list = cards.filter((c) => !waitsForHuman(c.stage) && !isPlanned(c));
      if (list.length === 0) continue; // the days before it are free for the next ones
      // The one before may have taken all the days there are: the last of them is shared then.
      const first = Math.min(start, Math.max(0, end - 1));
      const at = (i: number) => first + Math.floor((i * Math.max(0, end - first)) / list.length);
      list.forEach((c, i) => {
        const [from, to] = [workday(isBegun(c) ? 0 : at(i)), workday(Math.max(at(i), at(i + 1) - 1))];
        if (from !== null && to !== null) out.set(c.id, { kind: 'even', from, to, late: to > due || due < today });
      });
      start = Math.max(start, end);
    }
    return out;
  }

  const usual = usualOf(board);
  const furthest = dayAhead(pauses, today, FURTHEST);
  let k = 0;
  for (const { due, cards } of groups) {
    const steps = cards.map(() => said[k++] as Outlook);
    const own = cards.filter(isPlanned).map((c) => c.planned?.to as string).sort();
    for (const to of own) {
      const i = steps.findIndex((x) => x.likely === null || (dayAhead(pauses, today, x.likely) ?? to) >= to);
      steps.splice(i < 0 ? steps.length - 1 : i, 1);
    }
    for (const c of cards.filter((c) => !isPlanned(c))) {
      const step = steps.shift() as Outlook;
      if (waitsForHuman(c.stage)) continue;
      if (step.likely === null) {
        // Behind such a pause there is no day at all, near or far.
        if (furthest !== null) out.set(c.id, { kind: 'far', late: due !== undefined && due <= furthest });
        continue;
      }
      const to = dayAhead(pauses, today, step.likely);
      const begins = isBegun(c) ? 0 : step.likely - usual + 1;
      const from = begins <= 0 ? workday(0) : dayAhead(pauses, today, begins);
      if (to === null || from === null) continue;
      out.set(c.id, { kind: 'pace', from, to, safe: step.safe === null ? null : dayAhead(pauses, today, step.safe), late: due !== undefined && to > due });
    }
  }
  return out;
}
