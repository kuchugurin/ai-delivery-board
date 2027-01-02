// What the timeline shows and in what order: the milestones, the cards of each, what waits and what stands still. The table and the path of a phone are drawn from it.
import { acceptedAt, goesOn, isAccepted, milestoneOf, openQuestions } from '../../domain/board';
import type { Board, Card, Milestone } from '../../domain/board';
import type { Forecast, Laid } from '../../domain/outlook';
import { dayOfMilestone, inOrder, inTurn, partsOf, standingOf, stretchesOf, waitingOf, waitsForHuman } from '../../domain/timeline';
import type { Parts, Standing } from '../../domain/timeline';
import { t } from '../../i18n';
import { sinceOf } from '../age';
import { daysWords, localDay } from './words';

export interface Stop {
  readonly m: Milestone;
  readonly parts: Parts;
  readonly standing: Standing;
  /** Its cards in the order they are listed; while something is searched for, only those that were found. */
  readonly cards: readonly Card[];
  /** A date that moved along names the milestone it went with. */
  readonly board: Pick<Board, 'timeline'>;
}
export interface Plan {
  /** In the order of their days, the cancelled ones last. */
  readonly all: readonly Stop[];
  /** Those of them that are reached: one row until somebody wants to see them. */
  readonly passed: readonly Stop[];
  /** Those that go on, and those whose work was sent back after they were reached. While something is searched for, all that was found. */
  readonly stops: readonly Stop[];
  /** Cancelled: one row at the end. */
  readonly off: readonly Stop[];
  /** On the board, not accepted, in no milestone. */
  readonly loose: readonly Card[];
}

/** What is done comes first, in the order it was accepted. Then the queue: the order in which the others are to be accepted. */
export function queued(cards: readonly Card[]): Card[] {
  const done = cards.filter((c) => isAccepted(c.stage)).map((card) => ({ card, at: Date.parse(acceptedAt(card) ?? '') || 0 }));
  return [...done.sort((a, b) => a.at - b.at).map((x) => x.card), ...inTurn(cards.filter((c) => !isAccepted(c.stage)))];
}

/** `found`: which cards and milestones the search has found; `null` when nothing is searched for. */
export function planOf(board: Board, found: ((id: string) => boolean) | null): Plan {
  const parts = partsOf(board);
  const milestones = inOrder(board.timeline?.milestones ?? []);
  const stops = [...milestones.filter((m) => !m.cancelled), ...milestones.filter((m) => m.cancelled)].flatMap((m): Stop[] => {
    const mine = parts.get(m.id) ?? { open: [], accepted: [] };
    const cards = [...mine.open, ...mine.accepted].filter((c) => found === null || found(c.id));
    if (found !== null && cards.length === 0 && !found(m.id)) return [];
    return [{ m, parts: mine, standing: standingOf(m, mine), cards: queued(cards), board }];
  });
  // One with work that was sent back is not folded away: it is open again.
  const passed = found === null ? stops.filter((s) => s.standing === 'reached' && !isAgain(s)) : [];
  const off = found === null ? stops.filter((s) => s.standing === 'cancelled') : [];
  const loose = board.cards.filter((c) => !isAccepted(c.stage) && !milestoneOf(board, c.milestone) && (found === null || found(c.id)));
  return { all: stops, passed, stops: stops.filter((s) => !passed.includes(s) && !off.includes(s)), off, loose: queued(loose) };
}

/** It was reached, and a card of it has been sent back since: the day stays, and the work is open again. */
export const isAgain = ({ standing, parts }: Stop): boolean => standing === 'reached' && parts.open.length > 0;

/** What is unfolded at first: the nearest milestone that goes on and has cards. */
export const firstOpen = (plan: Plan): string | undefined => plan.stops.find((s) => goesOn(s.m) && s.cards.length > 0)?.m.id;

/** More cards than this, and more accepted ones among them than that: those are one row. */
const MANY = 15;
const MANY_ACCEPTED = 5;
export function foldedOf(cards: readonly Card[]): { readonly accepted: readonly Card[]; readonly rest: readonly Card[] } {
  const accepted = cards.filter((c) => isAccepted(c.stage));
  return cards.length > MANY && accepted.length > MANY_ACCEPTED ? { accepted, rest: cards.filter((c) => !isAccepted(c.stage)) } : { accepted: [], rest: cards };
}

/** The days that have to be on the scale: of a milestone, and of its cards. */
export const daysOf = ({ m }: Stop): string[] => [dayOfMilestone(m), ...(m.pinned ? [m.pinned.first] : [])];
export const plannedDays = (cards: readonly Card[]): string[] => cards.flatMap((c) => (c.planned && !isAccepted(c.stage) ? [c.planned.to] : []));
export const firstDays = (cards: readonly Card[]): string[] => cards.flatMap((c) => stretchesOf(c).slice(0, 1).map((s) => localDay(s.from)));

// ---------------------------------------------------------------------------------------------- what waits and what stands still

interface Days {
  readonly from: string;
  readonly to: string;
}
/** Days a person has planned that do not hold: they end after the date of the milestone, or that date has passed and the card is not accepted. */
export const isPlanLate = (days: Days, due: string | undefined, today: string): boolean => due !== undefined && (days.to > due || due < today);

/** What a folded milestone shows in one bar. */
export interface Whole {
  /** The first day of work, and the last one when everything is accepted. */
  readonly began: string | undefined;
  readonly ended: string | undefined;
  /** From what day to what day the cards that are left stand, laid out or planned by hand; `undefined`: there are none ahead. */
  readonly ahead: Days | undefined;
  /** The last of them is further than the count goes. */
  readonly isFar: boolean;
  /** The days are only shared evenly. */
  readonly isEven: boolean;
}
export function wholeOf(parts: Parts, said: Forecast | undefined, laid: ReadonlyMap<string, Laid>, today: string): Whole {
  const all = [...parts.accepted, ...parts.open];
  const began = firstDays(all).sort()[0];
  const ended = parts.open.length > 0 ? undefined : all.flatMap((c) => [acceptedAt(c)].filter((at) => at !== null).map(localDay)).sort().at(-1);
  const left = parts.open.filter((c) => !waitsForHuman(c.stage)).map((c) => c.planned ?? laid.get(c.id));
  const days = left.filter((x) => x !== undefined).filter((x) => 'from' in x);
  const isFar = said?.why === 'far' || left.some((x) => x !== undefined && 'kind' in x && x.kind === 'far');
  const first = days.map((x) => x.from).sort()[0] ?? today;
  const last = [...days.map((x) => x.to), ...(said?.likely ? [said.likely] : [])].sort().at(-1) ?? today;
  const from = began === undefined && first > today ? first : today;
  return { began, ended, ahead: left.length === 0 || (!isFar && (last < from || (days.length === 0 && !said?.likely))) ? undefined : { from, to: last }, isFar, isEven: days.some((x) => 'kind' in x && x.kind === 'even') };
}

/** Whether this card waits for the human now: work to accept, or a question. */
export const isWaiting = (card: Card): boolean => !isAccepted(card.stage) && (waitsForHuman(card.stage) || openQuestions(card).length > 0);
const DAY = 86_400_000;
/** Since the earliest thing it waits with. A moment nobody can read does not count. */
function waitedDays(card: Card, now: number): number {
  const since = [...openQuestions(card).map((q) => q.at), ...(waitsForHuman(card.stage) ? [sinceOf(card)] : [])].map((at) => Date.parse(at)).filter((at) => !Number.isNaN(at));
  return Math.floor((now - Math.min(now, ...since)) / DAY);
}

/** Longer than this in one stage, and nobody works on it: it has stopped. */
const STILL = 3;

export interface Facts {
  /** For whom the bars are amber. */
  readonly waits: string;
  /** What has stopped, or was sent back after the milestone was reached. */
  readonly still: string;
}
/** What was sent back after its milestone was reached. */
export const againWords = (n: number): string => t(`sent back: ${n}`, `вернули на доработку: ${n}`);
/** What there is to say about the work of a milestone; empty strings when there is nothing. `held`: whether an agent works on the card now. */
export function factsOf(stop: Stop, lead: boolean, held: (id: string) => boolean): Facts {
  const { m, parts } = stop;
  if (!goesOn(m) && !isAgain(stop)) return { waits: '', still: '' };
  const waiting = waitingOf(parts);
  const longest = Math.max(0, ...waiting.map((c) => waitedDays(c, Date.now())));
  const still = parts.open.filter((c) => c.stage !== 'inbox' && !isWaiting(c) && !held(c.id) && Date.now() - Date.parse(sinceOf(c)) > STILL * DAY).length;
  const n = waiting.length;
  const long = longest < 1 ? '' : t(`, the longest for ${daysWords(longest)}`, `, дольше всех ${daysWords(longest)}`);
  return {
    waits: n === 0 ? '' : (lead ? t(`waiting for you: ${n}`, `ждут вас: ${n}`) : t(`waiting for a decision: ${n}`, `ждут решения: ${n}`)) + long,
    still: isAgain(stop) ? againWords(parts.open.length) : still === 0 ? '' : t(`no movement for more than ${STILL} days: ${still}`, `без движения больше ${STILL} дней: ${still}`),
  };
}

// ---------------------------------------------------------------------------------------------- the queue of a milestone

/**
 * The order of a milestone is that of the board: a card changes its turn among the cards of its own stage, and work that is further goes first in any case. `queue`: the open cards
 * of the milestone without this one; `at`: how many of them come before it. The answer is what it has to stand before in its column, `null` for the end of it;
 * `undefined`: nothing has to change there.
 */
export function placeInColumn(board: Pick<Board, 'cards'>, queue: readonly Card[], card: Card, at: number): string | null | undefined {
  const isMate = (c: Card) => c.stage === card.stage && c.id !== card.id;
  const [before, after] = [queue.slice(0, at).filter(isMate), queue.slice(at).filter(isMate)];
  if (before.length + after.length === 0) return undefined;
  const column = board.cards.filter((c) => c.stage === card.stage);
  const own = column.indexOf(column.find((c) => c.id === card.id) ?? card);
  const placeOf = (c: Card) => column.findIndex((x) => x.id === c.id);
  if (before.every((c) => placeOf(c) < own) && after.every((c) => placeOf(c) > own)) return undefined;
  const next = after[0];
  if (next !== undefined) return next.id;
  const last = before.at(-1) as Card;
  return column.filter((c) => c.id !== card.id)[column.filter((c) => c.id !== card.id).findIndex((c) => c.id === last.id) + 1]?.id ?? null;
}

/** Whom a card would pass in its milestone, earlier and later; only a card of the same stage can be passed. */
export function neighbours(queue: readonly Card[], card: Card): { readonly before: Card | undefined; readonly after: Card | undefined } {
  const mates = queue.filter((c) => c.stage === card.stage);
  const i = mates.findIndex((c) => c.id === card.id);
  return { before: i > 0 ? mates[i - 1] : undefined, after: i < 0 ? undefined : mates[i + 1] };
}
