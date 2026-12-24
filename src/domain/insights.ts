// What the spend says: where the money went, what a task usually costs, what turned out dearer than usual, what is ahead.
// A pure module like economics.ts: it reads the report and adds no facts of its own, so every number here can be traced to it.
import { isReturn } from './board.ts';
import type { Board, Card, StageMove } from './board.ts';
import { MIN_HISTORY, dayOf, isAccepted, median, mondayOf, priceTokens, remainingOf, totalTokens, zeroTokens } from './economics.ts';
import type { CardEconomics, DaySpend, EconomicsReport } from './economics.ts';

/** The returns of a card, newest first. */
export const returnsOf = (card: Pick<Card, 'history'>): StageMove[] => card.history.filter((h) => isReturn(h.from, h.to)).reverse();

export interface ReturnsPicture {
  /** Every return of every card, newest first; the archive and the trash count too. */
  readonly list: ReadonlyArray<{ readonly card: Pick<Card, 'id' | 'title' | 'section'>; readonly move: StageMove; /** Which return of this card it was, from 1. */ readonly nth: number }>;
  readonly cards: number;
  /** Cards that have ever stood in Verify: what the returned ones are a part of. */
  readonly checked: number;
}

export function returnsPicture(board: Pick<Board, 'cards' | 'archive' | 'trash'>): ReturnsPicture {
  const all: Card[] = [...board.cards, ...board.archive, ...board.trash];
  const list = all.flatMap((card) => {
    const moves = returnsOf(card);
    return moves.map((move, i) => ({ card, move, nth: moves.length - i }));
  });
  return {
    list: list.sort((a, b) => Date.parse(b.move.at) - Date.parse(a.move.at)),
    cards: new Set(list.map((x) => x.card.id)).size,
    checked: all.filter((c) => c.stage === 'verify' || c.history.some((h) => h.from === 'verify' || h.to === 'verify')).length,
  };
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
  readonly kinds: { readonly again: number; readonly fresh: number; readonly answers: number };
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

/** The usual cost of a card of this size, and of any size while its own has too little history. */
export function usualOf(report: EconomicsReport): (card: Pick<CardEconomics, 'track'>) => number | null {
  const done = report.cards.filter(countsAsUsual);
  const any = done.length >= MIN_HISTORY ? median(done.map((c) => c.actual.api_usd)) : null;
  return ({ track }) => {
    const own = report.tracks.find((s) => s.track === track);
    return own && own.priced >= MIN_HISTORY ? own.median_api_usd : any;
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

const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const startOf = (day: string, step: Timeline['step']): string => (step === 'day' ? day : step === 'week' ? mondayOf(day) : `${day.slice(0, 7)}-01`);
const after = (start: string, step: Timeline['step']): string => (step === 'month' ? startOf(plus(start, 31), 'month') : plus(start, step === 'week' ? 7 : 1));

function timelineOf(report: EconomicsReport): Timeline {
  const spent = report.days;
  const newest = spent.at(-1)?.day;
  if (newest === undefined) return { step: 'day', buckets: [] };
  const counted = report.ledger_updated_at === '' ? newest : dayOf(report.ledger_updated_at);
  const last = counted > newest ? counted : newest;
  const first = [spent[0]?.day ?? newest, plus(last, 1 - LEAST_DAYS)].sort()[0] ?? newest;
  const long = (Date.parse(last) - Date.parse(first)) / DAY_MS + 1;
  const step = long <= MOST_DAYS ? 'day' : long <= MOST_WEEKS * 7 ? 'week' : 'month';
  const sums = new Map<string, { usd: number; api: number; tokens: number; accepted: number; costs: number[] }>();
  for (let start = startOf(first, step); start <= last; start = after(start, step)) sums.set(start, { usd: 0, api: 0, tokens: 0, accepted: 0, costs: [] });
  for (const x of spent) {
    const sum = sums.get(startOf(x.day, step));
    if (!sum) continue;
    sum.usd += x.api_usd;
    sum.api += x.billing === 'api' ? x.api_usd : 0;
    sum.tokens += x.tokens;
  }
  for (const c of report.cards) {
    const sum = c.accepted_at === null ? undefined : sums.get(startOf(dayOf(c.accepted_at), step));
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

export function insightsOf(report: EconomicsReport, agentId: string): Insights {
  const ahead = aheadOf(report, agentId);
  const usual = usualOf(report);
  const spent = report.cards.filter((c) => totalTokens(c.actual.tokens) > 0);

  const fates = FATES.map((id) => {
    const mine = spent.filter((c) => fateOf(c.place) === id);
    return id === 'outside' ? { id, usd: report.unattributed.api_usd, cards: 0 } : { id, usd: mine.reduce((s, c) => s + c.actual.api_usd, 0), cards: mine.length };
  });

  const sections = new Map<string, { spent: number; ahead: number; cards: number }>();
  for (const c of report.cards) {
    // What was thrown away is one line of its own above, not a part of a topic.
    if (fateOf(c.place) === 'dropped') continue;
    const s = sections.get(c.section) ?? { spent: 0, ahead: 0, cards: 0 };
    sections.set(c.section, { spent: s.spent + c.actual.api_usd, ahead: s.ahead + (ahead.get(c.id)?.api_usd ?? 0), cards: s.cards + 1 });
  }

  const above = spent
    .flatMap((card): AboveUsual[] => {
      const u = usual(card);
      return u !== null && u > 0 && card.actual.api_usd >= ABOVE * u ? [{ card, usual: u, times: card.actual.api_usd / u }] : [];
    })
    .sort((a, b) => b.card.actual.api_usd - b.usual - (a.card.actual.api_usd - a.usual));

  const kinds = { again: 0, fresh: 0, answers: 0 };
  for (const l of report.total.lines) {
    const price = report.config.models[l.model];
    const of = (part: Partial<typeof l.tokens>) => priceTokens({ ...zeroTokens(), ...part }, price) ?? 0;
    kinds.again += of({ cache_read: l.tokens.cache_read });
    kinds.fresh += of({ input: l.tokens.input, cache_write_5m: l.tokens.cache_write_5m, cache_write_1h: l.tokens.cache_write_1h });
    kinds.answers += of({ output: l.tokens.output });
  }

  const left = [...ahead.values()];
  const agent = report.config.agents.find((a) => a.id === agentId);
  const priced = agent !== undefined && report.config.models[agent.model] !== undefined;
  const history = report.cards.filter(countsAsUsual);
  return {
    fates,
    sections: [...sections].map(([section, s]) => ({ section, ...s })).filter((s) => s.spent + s.ahead > 0).sort((a, b) => b.spent - a.spent || b.ahead - a.ahead),
    time: timelineOf(report),
    usual: history.length >= MIN_HISTORY ? median(history.map((c) => c.actual.api_usd)) : null,
    above,
    ahead: { usd: priced ? left.reduce((s, x) => s + (x.api_usd ?? 0), 0) : null, tokens: left.reduce((s, x) => s + x.tokens, 0), known: left.length, open: report.cards.filter(isOpen).length },
    kinds,
  };
}
