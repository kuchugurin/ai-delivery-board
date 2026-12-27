// What the timeline shows and in what order: the milestones, the cards of each, what waits and what stands still. The table and the path of a phone are drawn from it.
import { acceptedAt, goesOn, isAccepted, milestoneOf, openQuestions } from '../../domain/board';
import type { Board, Card, Milestone } from '../../domain/board';
import { dayOfMilestone, inOrder, partsOf, standingOf, stretchesOf, waitingOf, waitsForHuman } from '../../domain/timeline';
import type { Parts, Standing } from '../../domain/timeline';
import { t } from '../../i18n';
import { sinceOf } from '../age';
import { REACHED } from '../view';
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
  /** Those of them that were reached long ago: one row until somebody wants to see them. */
  readonly earlier: readonly Stop[];
  /** The others. */
  readonly stops: readonly Stop[];
  /** On the board, not accepted, in no milestone. */
  readonly loose: readonly Card[];
}

/** When the work on a card began. One that was accepted without any has the day of that; `null`: not begun. */
export const begunAt = (card: Card): string | null => stretchesOf(card)[0]?.from ?? (isAccepted(card.stage) ? (acceptedAt(card) ?? card.created_at) : null);

/** By the beginning of the work; what has not begun goes last, as on the board. */
function listed(cards: readonly Card[]): Card[] {
  const begun = cards.map((card) => ({ card, at: Date.parse(begunAt(card) ?? '') || Infinity }));
  return begun.sort((a, b) => (a.at === b.at ? 0 : a.at - b.at)).map((x) => x.card);
}

/** `found`: which cards and milestones the search has found; `null` when nothing is searched for. */
export function planOf(board: Board, found: ((id: string) => boolean) | null): Plan {
  const parts = partsOf(board);
  const milestones = inOrder(board.timeline?.milestones ?? []);
  const stops = [...milestones.filter((m) => !m.cancelled), ...milestones.filter((m) => m.cancelled)].flatMap((m): Stop[] => {
    const mine = parts.get(m.id) ?? { open: [], accepted: [] };
    const cards = [...mine.open, ...mine.accepted].filter((c) => found === null || found(c.id));
    if (found !== null && cards.length === 0 && !found(m.id)) return [];
    return [{ m, parts: mine, standing: standingOf(m, mine), cards: listed(cards), board }];
  });
  const reached = stops.filter((s) => s.standing === 'reached');
  // One that is overdue may stand among them by its day, and it is not folded with them. Nor is one with work that was sent back.
  const earlier = found === null && reached.length > REACHED.shown ? reached.slice(0, -REACHED.kept).filter((s) => !isAgain(s)) : [];
  const loose = board.cards.filter((c) => !isAccepted(c.stage) && !milestoneOf(board, c.milestone) && (found === null || found(c.id)));
  return { all: stops, earlier, stops: stops.filter((s) => !earlier.includes(s)), loose: listed(loose) };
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
export const firstDays = (cards: readonly Card[]): string[] => cards.flatMap((c) => stretchesOf(c).slice(0, 1).map((s) => localDay(s.from)));

// ---------------------------------------------------------------------------------------------- what waits and what stands still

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
