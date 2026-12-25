// What the spend says: where the money went, what a task usually costs, what turned out dearer than usual, what is ahead.
// A pure module like economics.ts: it reads the report and adds no facts of its own, so every number here can be traced to it.
import { isReturn } from './board.ts';
import type { Board, Card, StageMove } from './board.ts';
import { MIN_HISTORY, dayOf, isAccepted, median, mondayOf, remainingOf, reportWithin, totalTokens } from './economics.ts';
import type { CardEconomics, DaySpend, EconomicsReport, KindsSpend } from './economics.ts';

/** The returns of a card, newest first. */
export const returnsOf = (card: Pick<Card, 'history'>): StageMove[] => card.history.filter((h) => isReturn(h.from, h.to)).reverse();

/**
 * The day a human first said about this work whether it is good: accepted it or sent it back. `null`: nobody has. A card that waits in Verify has
 * not passed yet, and one accepted there and taken back to Verify waits again.
 */
const decidedOn = (card: Pick<Card, 'history' | 'stage'>): string | null => {
  const move = card.history.find((h) => isReturn(h.from, h.to) || (h.from === 'verify' && isAccepted(h.to)));
  return move && (isAccepted(card.stage) || returnsOf(card).length > 0) ? dayOf(move.at) : null;
};

export interface ReturnsPicture {
  /** Every return of every card, newest first; the archive and the trash count too. */
  readonly list: ReadonlyArray<{ readonly card: Pick<Card, 'id' | 'title' | 'section'>; readonly move: StageMove; /** Which return of this card it was, from 1. */ readonly nth: number }>;
  readonly cards: number;
  /** Cards a human has accepted or sent back: what the returned ones are a part of. */
  readonly decided: number;
  /** Every one of them, and the day of the first decision. */
  readonly decisions: ReadonlyMap<string, string>;
  /** Cards that were ever sent back, whatever time is looked at: only the others have passed at the first try. */
  readonly back: ReadonlySet<string>;
}
/** From one day to another, both of them included. */
export interface Between {
  readonly from: string;
  readonly to: string;
}
const within = (time: Between | undefined, day: string): boolean => time === undefined || (day >= time.from && day <= time.to);
/** Whether a human accepted the card in this time. */
export const acceptedIn = (c: Pick<CardEconomics, 'accepted_at'>, time: Between): boolean => c.accepted_at !== null && within(time, dayOf(c.accepted_at));

export function returnsPicture(board: Pick<Board, 'cards' | 'archive' | 'trash'>): ReturnsPicture {
  const all: Card[] = [...board.cards, ...board.archive, ...board.trash];
  const list = all.flatMap((card) => {
    const moves = returnsOf(card);
    return moves.map((move, i) => ({ card, move, nth: moves.length - i }));
  });
  const decisions = new Map(all.flatMap((c) => ((day) => (day === null ? [] : [[c.id, day] as const]))(decidedOn(c))));
  const back = new Set(list.map((x) => x.card.id));
  return { list: list.sort((a, b) => Date.parse(b.move.at) - Date.parse(a.move.at)), cards: back.size, decided: decisions.size, decisions, back };
}
/** The returns made in this time, and the cards a human decided on in it for the first time. */
export function returnsWithin(picture: ReturnsPicture, time: Between): ReturnsPicture {
  const list = picture.list.filter((x) => within(time, dayOf(x.move.at)));
  const decisions = new Map([...picture.decisions].filter(([, day]) => within(time, day)));
  return { ...picture, list, cards: new Set(list.map((x) => x.card.id)).size, decided: decisions.size, decisions };
}

/** What became of the money. `waiting`: the work is done and stands in Verify until a human accepts it. */
export const FATES = ['accepted', 'waiting', 'open', 'outside', 'dropped'] as const;
export type Fate = (typeof FATES)[number];

export function fateOf(place: string | null): Fate {
  if (place === null || place === 'trash') return 'dropped';
  if (isAccepted(place)) return 'accepted';
  return place === 'verify' ? 'waiting' : 'open';
}

export const isOpen = (c: Pick<CardEconomics, 'place'>): boolean => ['waiting', 'open'].includes(fateOf(c.place));

export interface AboveUsual {
  readonly card: CardEconomics;
  readonly usual: number;
  readonly times: number;
}

/** All the time of the spend, without gaps, oldest first, up to the day the ledger was collected. Days, while there are few enough of them to be told apart. */
export interface Timeline {
  readonly step: 'day' | 'week' | 'month';
  /** `api`: the part of `usd` paid by the token. `usual`: the median of the cards accepted then. */
  readonly buckets: ReadonlyArray<{ readonly start: string; readonly usd: number; readonly api: number; readonly tokens: number; readonly accepted: number; readonly usual: number | null }>;
}

export interface Insights {
  /** The spend of the time that is looked at: the report itself, when that is all the time. */
  readonly now: EconomicsReport;
  readonly fates: ReadonlyArray<{ readonly id: Fate; readonly usd: number; readonly cards: number }>;
  /** The largest spend first, then by what is ahead. */
  readonly sections: ReadonlyArray<{ readonly section: string; readonly spent: number; readonly ahead: number; readonly cards: number }>;
  readonly time: Timeline;
  /** The median of accepted cards with spend; `null` while there are too few of them. */
  readonly usual: number | null;
  /** The furthest above the usual cost of their size first, in dollars. */
  readonly above: readonly AboveUsual[];
  /** `usd` is `null` when the model of the agent has no price. */
  readonly ahead: { readonly usd: number | null; readonly tokens: number; readonly known: number; readonly open: number };
  /** What the tokens were paid for: the context read again, the context read for the first time, the answers. */
  readonly kinds: KindsSpend;
}

/** From this many times the usual cost a card is worth a look. */
export const ABOVE = 2;
/** Longer than this it is counted by weeks, and then by months. */
export const MOST_DAYS = 35;
export const MOST_WEEKS = 26;
const LEAST_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Accepted, with spend, and every model in it has a price: a sum with a hole in it would pull the usual cost down. */
const countsAsUsual = (c: CardEconomics): boolean => c.place !== null && isAccepted(c.place) && totalTokens(c.actual.tokens) > 0 && !c.actual.unpriced;

/** The usual cost of a card of this size; `null` while too few of them are accepted. */
export function usualOf(report: EconomicsReport): (card: Pick<CardEconomics, 'track'>) => number | null {
  return ({ track }) => {
    const own = report.tracks.find((s) => s.track === track);
    return own && own.priced >= MIN_HISTORY ? own.median_api_usd : null;
  };
}

/** What is left to spend on the open cards if this agent finishes all of them. */
export function aheadOf(report: EconomicsReport, agentId: string): ReadonlyMap<string, { readonly tokens: number; readonly api_usd: number | null }> {
  return new Map(
    report.cards.filter(isOpen).flatMap((c) => {
      const forecast = c.forecast.find((f) => f.agent === agentId);
      return forecast ? [[c.id, remainingOf(c, forecast)] as const] : [];
    }),
  );
}

export const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const startOf = (day: string, step: Timeline['step']): string => (step === 'day' ? day : step === 'week' ? mondayOf(day) : `${day.slice(0, 7)}-01`);
export const after = (start: string, step: Timeline['step']): string => (step === 'month' ? startOf(plus(start, 31), 'month') : plus(start, step === 'week' ? 7 : 1));

/** Days, while there are few enough of them to be told apart. */
export function stepFor(first: string, last: string): Timeline['step'] {
  const long = (Date.parse(last) - Date.parse(first)) / DAY_MS + 1;
  return long <= MOST_DAYS ? 'day' : long <= MOST_WEEKS * 7 ? 'week' : 'month';
}

interface Columns {
  readonly step: Timeline['step'];
  /** The first day of each. */
  readonly starts: readonly string[];
}
/** This time cut into columns. */
export function columnsIn({ from, to }: Between): Columns {
  const step = stepFor(from, to);
  const starts: string[] = [];
  for (let start = startOf(from, step); start <= to; start = after(start, step)) starts.push(start);
  return { step, starts };
}
/** The time from the first of these days to the last one, and at least a week. */
export function columnsOf(days: readonly string[]): Columns {
  const sorted = [...days].sort();
  const last = sorted.at(-1);
  return last === undefined ? { step: 'day', starts: [] } : columnsIn({ from: [sorted[0] ?? last, plus(last, 1 - LEAST_DAYS)].sort()[0] ?? last, to: last });
}
/** Up to the day the ledger was collected: what is not in it yet is not an empty day. */
const countedOn = (report: EconomicsReport): string[] => (report.ledger_updated_at === '' ? [] : [dayOf(report.ledger_updated_at)]);

/** `now`: the spend of this time. What a card has cost is taken from the whole report. */
function timelineOf(report: EconomicsReport, now: EconomicsReport, time?: Between): Timeline {
  const spent = now.days;
  if (report.days.length === 0) return { step: 'day', buckets: [] };
  const { step, starts } = time ? columnsIn(time) : columnsOf([...spent.map((x) => x.day), ...countedOn(report)]);
  const sums = new Map(starts.map((start) => [start, { usd: 0, api: 0, tokens: 0, accepted: 0, costs: [] as number[] }]));
  for (const x of spent) {
    const sum = sums.get(startOf(x.day, step));
    if (!sum) continue;
    sum.usd += x.api_usd;
    sum.api += x.billing === 'api' ? x.api_usd : 0;
    sum.tokens += x.tokens;
  }
  for (const c of report.cards) {
    const sum = c.accepted_at === null || !within(time, dayOf(c.accepted_at)) ? undefined : sums.get(startOf(dayOf(c.accepted_at), step));
    if (!sum) continue;
    sum.accepted += 1;
    if (countsAsUsual(c)) sum.costs.push(c.actual.api_usd);
  }
  return { step, buckets: [...sums].map(([start, { costs, ...sum }]) => ({ start, ...sum, usual: costs.length > 0 ? median(costs) : null })) };
}

/** The same time divided: into models, topics or whatever `idOf` says. `of`: what is counted, dollars at API prices if nothing is said. */
export function spentBy(report: EconomicsReport, time: Timeline, idOf: (x: DaySpend) => string, of: (x: DaySpend) => number = (x) => x.api_usd): ReadonlyMap<string, readonly number[]> {
  const at = new Map(time.buckets.map((b, i) => [b.start, i]));
  const parts = new Map<string, number[]>();
  for (const x of report.days) {
    const i = at.get(startOf(x.day, time.step));
    if (i === undefined) continue;
    const id = idOf(x);
    const part = parts.get(id) ?? time.buckets.map(() => 0);
    part[i] = (part[i] ?? 0) + of(x);
    parts.set(id, part);
  }
  return parts;
}

/** What one accepted card costs; `null` while there are too few of them. */
export function usualIn(report: EconomicsReport, time?: Between): number | null {
  const costs = report.cards.filter((c) => countsAsUsual(c) && (time === undefined || acceptedIn(c, time))).map((c) => c.actual.api_usd);
  return costs.length >= ENOUGH ? median(costs) : null;
}

/** `time`: only the spend of these days. What is ahead and what is dearer than usual are said of a card as a whole, whatever the time. */
export function insightsOf(report: EconomicsReport, agentId: string, time?: Between): Insights {
  const now = time ? reportWithin(report, time.from, time.to) : report;
  const ahead = aheadOf(report, agentId);
  const usual = usualOf(report);
  const spent = report.cards.filter((c) => totalTokens(c.actual.tokens) > 0);

  const fates = FATES.map((id) => {
    const mine = now.cards.filter((c) => totalTokens(c.actual.tokens) > 0 && fateOf(c.place) === id);
    return id === 'outside' ? { id, usd: now.unattributed.api_usd, cards: 0 } : { id, usd: mine.reduce((s, c) => s + c.actual.api_usd, 0), cards: mine.length };
  });

  const sections = new Map<string, { spent: number; ahead: number; cards: number }>();
  for (const c of now.cards) {
    // What was thrown away is one line of its own above, not a part of a topic.
    if (fateOf(c.place) === 'dropped') continue;
    const s = sections.get(c.section) ?? { spent: 0, ahead: 0, cards: 0 };
    const counts = time === undefined || totalTokens(c.actual.tokens) > 0;
    sections.set(c.section, { spent: s.spent + c.actual.api_usd, ahead: s.ahead + (ahead.get(c.id)?.api_usd ?? 0), cards: s.cards + (counts ? 1 : 0) });
  }

  const above = spent
    .flatMap((card): AboveUsual[] => {
      const u = usual(card);
      return u !== null && u > 0 && card.actual.api_usd >= ABOVE * u ? [{ card, usual: u, times: card.actual.api_usd / u }] : [];
    })
    .sort((a, b) => b.card.actual.api_usd - b.usual - (a.card.actual.api_usd - a.usual));

  const left = [...ahead.values()];
  const agent = report.config.agents.find((a) => a.id === agentId);
  const priced = agent !== undefined && report.config.models[agent.model] !== undefined;
  return {
    now,
    fates,
    sections: [...sections].map(([section, s]) => ({ section, ...s })).filter((s) => s.spent + s.ahead > 0).sort((a, b) => b.spent - a.spent || b.ahead - a.ahead),
    time: timelineOf(report, now, time),
    usual: usualIn(report, time),
    above,
    ahead: { usd: priced ? left.reduce((s, x) => s + (x.api_usd ?? 0), 0) : null, tokens: left.reduce((s, x) => s + x.tokens, 0), known: left.length, open: report.cards.filter(isOpen).length },
    kinds: now.kinds,
  };
}

// ---------------------------------------------------------------------------------------------- what a card costs

/** Of fewer than this many nobody says an average, "nine of ten" or "a third of them". */
export const ENOUGH = 5;

/** What accepted cards have cost. `null`: there are too few of them to say. */
export interface Prices {
  readonly cards: number;
  readonly mean: number | null;
  readonly usual: number | null;
  /** Nine of ten cost no more. */
  readonly high: number | null;
  readonly tokens: number | null;
}
const meanOf = (list: readonly number[]): number | null => (list.length === 0 ? null : list.reduce((n, x) => n + x, 0) / list.length);
export const highOf = (list: readonly number[]): number | null => (list.length < ENOUGH ? null : ([...list].sort((a, b) => a - b)[Math.ceil(list.length * 0.9) - 1] ?? null));

/** `least`: from how many cards the average and the median are said. A column of a chart shows any: how many cards it has is said beside it. */
export function pricesOf(cards: readonly CardEconomics[], least = ENOUGH): Prices {
  const done = cards.filter((c) => c.place !== null && isAccepted(c.place) && totalTokens(c.actual.tokens) > 0);
  // A card with a model without a price costs more than its sum says.
  const usd = done.filter(countsAsUsual).map((c) => c.actual.api_usd);
  const enough = usd.length >= least && usd.length > 0;
  return {
    cards: done.length,
    mean: enough ? meanOf(usd) : null,
    usual: enough ? median(usd) : null,
    high: highOf(usd),
    tokens: done.length >= least ? meanOf(done.map((c) => totalTokens(c.actual.tokens))) : null,
  };
}

/** The same by the time a human accepted them, and what is spent on the cards nobody has accepted yet. */
export interface PriceTime {
  readonly step: Timeline['step'];
  readonly buckets: ReadonlyArray<Prices & { readonly start: string; readonly open: number }>;
}
export function priceTimeOf(report: EconomicsReport, time?: Between): PriceTime {
  const accepted = report.cards.filter((c) => c.accepted_at !== null && within(time, dayOf(c.accepted_at)) && totalTokens(c.actual.tokens) > 0);
  if (report.days.length === 0) return { step: 'day', buckets: [] };
  const { step, starts } = time ? columnsIn(time) : columnsOf([...report.days.map((x) => x.day), ...accepted.map((c) => dayOf(c.accepted_at ?? '')), ...countedOn(report)]);
  const open = new Set(report.cards.filter(isOpen).map((c) => c.id));
  return {
    step,
    buckets: starts.map((start) => ({
      start,
      ...pricesOf(accepted.filter((c) => startOf(dayOf(c.accepted_at ?? ''), step) === start), 1),
      open: report.days.reduce((n, x) => (x.card !== null && open.has(x.card) && within(time, x.day) && startOf(x.day, step) === start ? n + x.api_usd : n), 0),
    })),
  };
}

// ---------------------------------------------------------------------------------------------- what a return costs

export interface ReworkSum {
  /** Cards a human has accepted or sent back, and those of them that were never sent back. */
  readonly decided: number;
  readonly clean: number;
  readonly returns: number;
  /** Spent on cards after they had been sent back. */
  readonly usd: number;
  readonly tokens: number;
}
export interface Rework {
  readonly step: Timeline['step'];
  readonly total: ReworkSum;
  /** A card stands on the day of the first decision, a return and what it has cost on the day of the return. */
  readonly buckets: ReadonlyArray<ReworkSum & { readonly start: string }>;
}

/** What the agents have spent on the card after this return, until the next one. */
export const redoneAfter = (card: CardEconomics | undefined, nth: number): { readonly api_usd: number; readonly tokens: number } => card?.redone[nth - 1] ?? { api_usd: 0, tokens: 0 };

/** `only`: the cards it is about; all of them if nothing is said. `time`: only what happened in it. */
export function reworkOf(report: EconomicsReport, whole: ReturnsPicture, only: (id: string) => boolean = () => true, time?: Between): Rework {
  const cards = new Map(report.cards.map((c) => [c.id, c]));
  const picture = time ? returnsWithin(whole, time) : whole;
  const decisions = [...picture.decisions].filter(([id]) => only(id));
  const returns = picture.list.filter((x) => only(x.card.id)).map((x) => ({ day: dayOf(x.move.at), ...redoneAfter(cards.get(x.card.id), x.nth) }));
  const sumOf = (within: (day: string) => boolean): ReworkSum => {
    const seen = decisions.filter(([, day]) => within(day));
    const sent = returns.filter((x) => within(x.day));
    return { decided: seen.length, clean: seen.filter(([id]) => !picture.back.has(id)).length, returns: sent.length, usd: sent.reduce((n, x) => n + x.api_usd, 0), tokens: sent.reduce((n, x) => n + x.tokens, 0) };
  };
  const { step, starts } = time ? columnsIn(time) : columnsOf([...decisions.map(([, day]) => day), ...returns.map((x) => x.day)]);
  return { step, total: sumOf(() => true), buckets: starts.map((start) => ({ start, ...sumOf((day) => startOf(day, step) === start) })) };
}
