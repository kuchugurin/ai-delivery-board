// "My costs": everything the agents of one person have spent, on all the projects together. Every project is counted by the report it has on its own
// page (economics.ts), so the sums here are the sums there; this module only puts them side by side, for any time and any project.
// A pure module with no I/O and no clock.
//
// THREE KINDS OF MONEY, and they are not mixed up:
//   - calculated API cost: tokens by their price, where every token is paid for;
//   - estimate of work by subscription: the same count for work that is not paid by the token;
//   - price of the subscription: what is really paid for it in a month, as the person has written it down. A day costs its part of the month.
import { dayOf, median } from './economics.ts';
import type { CardEconomics, DaySpend, DayWork, EconomicsReport, HarnessId } from './economics.ts';
import { onDay } from './dated.ts';
import type { History } from './dated.ts';
import { after, fateOf, plus, startOf, stepFor } from './insights.ts';
import type { Fate, Timeline } from './insights.ts';
import { comparedWith, isIn, lastDays, periodOf } from './period.ts';
import type { Span } from './period.ts';

/** With fewer accepted tasks than this the spend for one of them says nothing. */
export const FEW = 5;

export interface BookCard extends Pick<CardEconomics, 'id' | 'title' | 'track' | 'place'> {
  /** The day a person accepted it, by the clock of this computer. */
  readonly accepted: string | null;
  /** What it has cost since its first day; `null`: a part of it has no price. */
  readonly usd: number | null;
  readonly tokens: number;
}
export interface Book {
  readonly today: string;
  /** When the logs were read last. */
  readonly counted_at: string;
  readonly projects: readonly { readonly name: string; readonly days: readonly DaySpend[]; readonly cards: readonly BookCard[] }[];
  /** Projects whose board or ledger cannot be read. */
  readonly unread: readonly { readonly name: string; readonly why: string }[];
  /** Tokens of the work outside the projects of the board: only how many on which day, by which program. */
  readonly loose: readonly { readonly day: string; readonly harness: string; readonly tokens: number }[];
  /** Dollars a month. */
  readonly subscriptions: readonly { readonly harness: HarnessId; readonly history: History<number> }[];
  /** How models are called. */
  readonly titles: Readonly<Record<string, string>>;
}

/** The same work with the kinds of its tokens and their prices. It is asked for only when it is taken away as a file. */
export type BookWork = DayWork & { readonly project: string };

export const bookOf = (reports: readonly EconomicsReport[], rest: Omit<Book, 'projects' | 'titles' | 'counted_at'>): Book => ({
  ...rest,
  counted_at: reports.map((r) => r.ledger_updated_at).sort().at(-1) ?? '',
  projects: reports.map((r) => ({
    name: r.tenant,
    days: r.days.map(({ kinds: _k, hole: _h, ...day }) => day),
    cards: r.cards
      .filter((c) => c.accepted_at !== null || c.actual.lines.length > 0)
      .map((c) => ({ id: c.id, title: c.title, track: c.track, place: c.place, accepted: c.accepted_at === null ? null : dayOf(c.accepted_at), usd: c.actual.unpriced ? null : c.actual.api_usd, tokens: r.days.reduce((n, d) => n + (d.card === c.id ? d.tokens : 0), 0) })),
  })),
  titles: Object.fromEntries(reports.flatMap((r) => Object.entries(r.config.models).map(([id, m]) => [id, m.title]))),
});

export interface Sums {
  readonly usd: number;
  /** The part of `usd` paid by the token; the rest is the estimate of work by subscription. */
  readonly api: number;
  readonly tokens: number;
}
export interface Row extends DaySpend {
  readonly project: string;
}
export interface ProjectLine {
  readonly name: string;
  readonly now: Sums;
  readonly was: Sums | null;
  readonly accepted: number;
  readonly acceptedBefore: number;
}
export interface TaskLine {
  readonly project: string;
  readonly card: BookCard;
  readonly fate: Fate;
  readonly now: Sums;
  /** The one with the most tokens. */
  readonly model: string;
}
/** What one agent program has cost, the three kinds of money apart. */
export interface Program {
  readonly harness: HarnessId;
  /** Price of the subscription: what the days of this time have cost, without `outside`. `null`: on some day of the work by subscription there is no price. */
  readonly fee: number | null;
  /** The part of that price which the work outside the projects took. Of that work only tokens are known, so tokens divide it. */
  readonly outside: number;
  /** Calculated API cost. */
  readonly api: number;
  /** Estimate of the work by subscription. */
  readonly work: number;
  readonly tokens: number;
  /** Dollars a month, as it is now; `null`: it was never written down. */
  readonly month: number | null;
  readonly history: History<number>;
}
export interface Spending {
  readonly from: string;
  readonly to: string;
  readonly step: Timeline['step'];
  readonly buckets: readonly (Sums & { readonly start: string; readonly accepted: number; readonly usual: number | null })[];
  /** Of the chosen project, or of all. */
  readonly rows: readonly Row[];
  readonly total: Sums & { readonly accepted: number; readonly usual: number | null };
  /** The same time before it; `null`: the work began later than that. */
  readonly before: (Sums & { readonly accepted: number; readonly usual: number | null }) | null;
  /** Always all of them. */
  readonly projects: readonly ProjectLine[];
  readonly tasks: readonly TaskLine[];
  readonly price: {
    /** All the spend of this time for one task accepted in it; `null`: there are too few of them. */
    readonly each: number | null;
    /** Spent in this time on tasks that wait for acceptance, and on those still in work. */
    readonly waiting: number;
    readonly open: number;
    /** What the accepted tasks themselves have cost since their first day. */
    readonly mean: number | null;
    readonly usual: number | null;
    readonly accepted: number;
  };
  /** Always of all the projects: a subscription is one for them. `real`: all that was paid, also for the work outside them; `null` while a price is missing. */
  readonly money: { readonly programs: readonly Program[]; readonly real: number | null; readonly outside: number };
  /** The parts of all the tokens that have a project and a card; `null`: there were none, or a project is chosen. */
  readonly bound: { readonly project: number; readonly task: number } | null;
}

export const sumsOf = (rows: Iterable<Pick<DaySpend, 'api_usd' | 'billing' | 'tokens'>>): Sums => {
  const sum = { usd: 0, api: 0, tokens: 0 };
  for (const r of rows) {
    sum.usd += r.api_usd;
    if (r.billing === 'api') sum.api += r.api_usd;
    sum.tokens += r.tokens;
  }
  return sum;
};
/** The largest sum first. */
export function groupBy<T extends Pick<DaySpend, 'api_usd' | 'billing' | 'tokens'>>(rows: readonly T[], idOf: (r: T) => string): { readonly id: string; readonly now: Sums; readonly rows: readonly T[] }[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const id = idOf(r);
    const group = groups.get(id);
    if (group) group.push(r);
    else groups.set(id, [r]);
  }
  return [...groups].map(([id, list]) => ({ id, now: sumsOf(list), rows: list })).sort((a, b) => b.now.usd - a.now.usd || b.now.tokens - a.now.tokens);
}
const monthLength = (day: string): number => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();

/** What the programs have cost from one day to another. A month of a subscription is paid for also when there was no work in it. */
function programsOf(book: Book, rows: readonly Row[], from: string, to: string): Program[] {
  const own = new Map(book.subscriptions.map((s) => [s.harness, s.history]));
  return [...new Set([...rows.map((r) => r.harness), ...own.keys()])].flatMap((harness): Program[] => {
    const history = own.get(harness) ?? [];
    const mine = rows.filter((r) => r.harness === harness);
    const first = mine.filter((r) => r.billing === 'subscription').map((r) => r.day).sort()[0];
    const named = history.at(-1)?.since ?? '';
    // From the day that was named, or from the first work done with it.
    const since = [named === '' ? undefined : named, first].filter((x) => x !== undefined).sort()[0];
    let fee = 0;
    if (since !== undefined) for (let day = since > from ? since : from; day <= to; day = plus(day, 1)) fee += (onDay(history, day)?.value ?? 0) / monthLength(day);
    const now = mine.filter((r) => r.day >= from && r.day <= to);
    const { usd, api, tokens } = sumsOf(now);
    const month = onDay(history, book.today)?.value ?? null;
    if (fee === 0 && tokens === 0 && !month) return [];
    const hole = now.some((r) => r.billing === 'subscription' && onDay(history, r.day) === undefined);
    const inside = now.reduce((n, r) => n + (r.billing === 'subscription' ? r.tokens : 0), 0);
    const elsewhere = book.loose.reduce((n, x) => n + (x.harness === harness && since !== undefined && x.day >= since && x.day >= from && x.day <= to ? x.tokens : 0), 0);
    const outside = hole || elsewhere === 0 ? 0 : (fee * elsewhere) / (inside + elsewhere);
    return [{ harness, fee: hole ? null : fee - outside, outside, api, work: usd - api, tokens, month, history }];
  }).sort((a, b) => b.work + b.api - a.work - a.api || b.tokens - a.tokens);
}

/** `days`: so many up to today, or a span of the calendar; `null` is all the time. `project`: `null` is all of them. */
export function spendingOf(book: Book, { days, project }: { readonly days: number | Span | null; readonly project: string | null }): Spending {
  const to = book.today;
  const all: Row[] = book.projects.flatMap((p) => p.days.map((d) => ({ ...d, project: p.name })));
  const began = [...all.map((r) => r.day), ...book.loose.map((x) => x.day)].sort()[0] ?? to;
  const period = typeof days === 'number' ? lastDays(days, to) : periodOf(days ?? '0', to, began);
  const { from } = period;
  const was = comparedWith(period, began);
  const known = was !== null;
  const inTime = (day: string) => isIn(period, day);
  const inTimeBefore = (day: string) => was !== null && isIn(was, day);
  const chosen = (name: string) => project === null || name === project;

  const now = all.filter((r) => inTime(r.day));
  const rows = now.filter((r) => chosen(r.project));
  const done = book.projects.flatMap((p) => p.cards.filter((c) => c.accepted !== null).map((c) => ({ ...c, project: p.name, accepted: c.accepted as string })));
  const costsOf = (list: typeof done) => list.flatMap((c) => (c.tokens > 0 && c.usd !== null ? [c.usd] : []));
  const usualOf = (list: typeof done, least = FEW): number | null => ((costs) => (costs.length >= least ? median(costs) : null))(costsOf(list));
  const mine = done.filter((c) => chosen(c.project) && inTime(c.accepted));
  const mineBefore = done.filter((c) => chosen(c.project) && inTimeBefore(c.accepted));
  const total = { ...sumsOf(rows), accepted: mine.length, usual: usualOf(mine) };

  const step = stepFor(from, to);
  const buckets: Spending['buckets'][number][] = [];
  const at = new Map<string, Row[]>();
  for (const r of rows) at.set(startOf(r.day, step), [...(at.get(startOf(r.day, step)) ?? []), r]);
  for (let start = startOf(from, step); start <= to; start = after(start, step)) {
    const cards = mine.filter((c) => startOf(c.accepted, step) === start);
    buckets.push({ start, ...sumsOf(at.get(start) ?? []), accepted: cards.length, usual: usualOf(cards, 1) });
  }

  const cards = new Map<string, BookCard>(book.projects.flatMap((p) => p.cards.map((c) => [`${p.name} ${c.id}`, c])));
  const tasks = groupBy(rows.filter((r) => r.card !== null), (r) => `${r.project} ${r.card}`).flatMap((g): TaskLine[] => {
    const card = cards.get(g.id);
    const model = [...groupBy(g.rows, (r) => r.model)].sort((a, b) => b.now.tokens - a.now.tokens)[0]?.id ?? '';
    return card ? [{ project: g.rows[0]?.project ?? '', card, fate: fateOf(card.place), now: g.now, model }] : [];
  });
  const on = (fate: Fate) => tasks.reduce((n, x) => n + (x.fate === fate ? x.now.usd : 0), 0);
  const costs = costsOf(mine);

  const programs = programsOf(book, all, from, to);
  const everything = sumsOf(now).tokens + book.loose.reduce((n, x) => n + (inTime(x.day) ? x.tokens : 0), 0);
  return {
    from,
    to,
    step,
    buckets,
    rows,
    total,
    before: known ? { ...sumsOf(all.filter((r) => chosen(r.project) && inTimeBefore(r.day))), accepted: mineBefore.length, usual: usualOf(mineBefore) } : null,
    projects: book.projects
      .map((p) => ({
        name: p.name,
        now: sumsOf(p.days.filter((d) => inTime(d.day))),
        was: known ? sumsOf(p.days.filter((d) => inTimeBefore(d.day))) : null,
        accepted: done.filter((c) => c.project === p.name && inTime(c.accepted)).length,
        acceptedBefore: done.filter((c) => c.project === p.name && inTimeBefore(c.accepted)).length,
      }))
      .filter((p) => p.now.tokens > 0 || p.accepted > 0)
      .sort((a, b) => b.now.usd - a.now.usd || b.now.tokens - a.now.tokens),
    tasks,
    price: { each: mine.length < FEW ? null : total.usd / mine.length, waiting: on('waiting'), open: on('open'), mean: costs.length >= FEW ? costs.reduce((a, b) => a + b, 0) / costs.length : null, usual: total.usual, accepted: mine.length },
    money: { programs, real: programs.some((p) => p.fee === null) ? null : programs.reduce((n, p) => n + (p.fee ?? 0) + p.outside + p.api, 0), outside: programs.reduce((n, p) => n + p.outside, 0) },
    bound: project !== null || everything === 0 ? null : { project: sumsOf(now).tokens / everything, task: sumsOf(now.filter((r) => r.card !== null)).tokens / everything },
  };
}
