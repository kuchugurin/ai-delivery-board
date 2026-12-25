// What the Costs tab says: the parts add up to the whole, nothing is compared with too little history, a week has no gaps.
import { describe, expect, it, vi } from 'vitest';
import { TOKEN_KINDS, economicsReport, formatUsdShort, mondayOf, reportWithin, zeroTokens } from '../src/domain/economics';
import type { EconomicsConfig, UsageLedger, UsageSession } from '../src/domain/economics';
import { MOST_DAYS, acceptedIn, insightsOf, priceTimeOf, pricesOf, returnsPicture, returnsWithin, reworkOf, spentBy, usualIn, usualOf } from '../src/domain/insights';
import { createCard, emptyBoard } from '../src/domain/board';
import type { Board, Card, StageId, TrackId } from '../src/domain/board';
import { setLangResolver } from '../src/i18n';

setLangResolver(() => 'en');
const NOW = '2026-11-02T10:00:00+03:00';
/** One dollar per million of any kind, so dollars in the tests are millions of tokens. */
const price = { title: 'Model', source: 'test', ...Object.fromEntries(TOKEN_KINDS.map((k) => [k, 1])) } as EconomicsConfig['models'][string];
const CONFIG: EconomicsConfig = {
  checked: '2026-11-01',
  models: { m: price },
  agents: [
    { id: 'a', title: 'Agent', harness: 'claude-code', model: 'm', billing: 'api' },
    { id: 'x', title: 'No price', harness: 'codex', model: 'unknown', billing: 'api' },
  ],
  billing_rules: [],
};

function session(card: string | null, usd: number, ended = '2026-11-04T10:00:00Z', kind: (typeof TOKEN_KINDS)[number] = 'cache_read'): UsageSession {
  const id = `${card}-${usd}-${ended}-${kind}`;
  return { key: id, harness: 'claude-code', session: id, folder: 'shop', started_at: ended, ended_at: ended, billing_hint: 'api', parts: [{ card, model: 'm', messages: 1, tokens: { ...zeroTokens(), [kind]: usd * 1_000_000 }, cost_usd: null }] };
}
const ledger = (...sessions: UsageSession[]): UsageLedger => ({ schema: 1, updated_at: '2026-11-20T10:00:00Z', sessions });

function add(b: Board, stage: StageId, section = '', track: TrackId = 'small', accepted = '2026-11-05T12:00:00+03:00'): Card {
  const c = createCard(b, { title: 'x', criteria: ['ok'], section, track }, NOW);
  c.stage = stage;
  if (stage === 'release') c.history.push({ at: accepted, from: 'verify', to: 'release' });
  return c;
}
const insights = (b: Board, l: UsageLedger, agent = 'a') => insightsOf(economicsReport('shop', b, l, CONFIG), agent);

describe('where the money went', () => {
  it('every dollar has one fate, and together they are the whole', () => {
    const b = emptyBoard();
    for (const stage of ['release', 'verify', 'build', 'inbox'] as const) add(b, stage);
    const [dropped] = b.cards.splice(3, 1);
    b.trash.push({ ...dropped, shelf: { at: NOW, from: 'inbox', reason: 'no' } });
    // K-009 is not on the board any more, but its money is spent.
    const l = ledger(session('K-001', 10), session('K-002', 20), session('K-003', 5), session('K-004', 3), session('K-009', 2), session(null, 4));
    const { fates } = insights(b, l);
    expect(Object.fromEntries(fates.map((f) => [f.id, [f.usd, f.cards]]))).toEqual({ accepted: [10, 1], waiting: [20, 1], open: [5, 1], outside: [4, 0], dropped: [5, 2] });
    expect(fates.reduce((s, f) => s + f.usd, 0)).toBe(economicsReport('shop', b, l, CONFIG).total.api_usd);
  });

  it('a section counts what is spent and what is ahead; the largest spend comes first', () => {
    const b = emptyBoard();
    for (const s of ['Search', 'Search', 'Checkout']) add(b, 'release', s);
    add(b, 'inbox', 'Search');
    const { sections, ahead } = insights(b, ledger(session('K-001', 10), session('K-002', 10), session('K-003', 30)));
    expect(sections).toEqual([
      { section: 'Checkout', spent: 30, ahead: 0, cards: 1 },
      { section: 'Search', spent: 20, ahead: 10, cards: 3 },
    ]);
    expect(ahead).toEqual({ usd: 10, tokens: 10_000_000, known: 1, open: 1 });
  });

  it('an agent without a price has no sum instead of a zero', () => {
    const b = emptyBoard();
    for (let i = 0; i < 3; i++) add(b, 'release');
    add(b, 'inbox');
    expect(insights(b, ledger(session('K-001', 10), session('K-002', 10), session('K-003', 10)), 'x').ahead).toMatchObject({ usd: null, known: 1 });
  });

  it('one dear card says nothing of what is ahead: neither the open ones of its size nor the small ones get its price', () => {
    const b = emptyBoard();
    add(b, 'release', '', 'full');
    add(b, 'inbox', '', 'full');
    add(b, 'inbox', '', 'small');
    expect(insights(b, ledger(session('K-001', 194))).ahead).toEqual({ usd: 0, tokens: 0, known: 0, open: 2 });
  });

  it('tells reading the same context again from what is new and from the answers', () => {
    const l = ledger(session(null, 7), session(null, 2, undefined, 'cache_write_1h'), session(null, 1, undefined, 'input'), session(null, 4, undefined, 'output'));
    expect(insights(emptyBoard(), l).kinds).toEqual({ again: 7, fresh: 3, answers: 4 });
  });
});

describe('the usual cost', () => {
  it('says no median until five cards are accepted, and calls nothing dear until there are three of its size', () => {
    const with_ = (accepted: number) => {
      const b = emptyBoard();
      for (let i = 0; i < accepted; i++) add(b, 'release');
      add(b, 'verify');
      const i = insights(b, ledger(...b.cards.map((c) => session(c.id, c.stage === 'release' ? 1 : 90))));
      return [i.usual, i.above.length];
    };
    expect([2, 3, 4, 5].map(with_)).toEqual([[null, 0], [null, 1], [null, 1], [1, 1]]);
  });

  it('a card with a model without a price does not pull the usual cost down', () => {
    const b = emptyBoard();
    for (let i = 0; i < 6; i++) add(b, 'release');
    const hole = session('K-006', 50);
    (hole.parts as { model: string }[])[0]!.model = 'unknown';
    const five = ['K-001', 'K-002', 'K-003', 'K-004', 'K-005'].map((id) => session(id, 10));
    expect(insights(b, ledger(...five, hole)).usual).toBe(10);
    expect(insights(b, ledger(...five.slice(1), hole)).usual).toBe(null);
    const sizeOf = (sessions: UsageSession[]) => usualOf(economicsReport('shop', b, ledger(...sessions, hole), CONFIG))({ track: 'small' });
    expect([sizeOf(five.slice(2)), sizeOf(five.slice(3))]).toEqual([10, null]);
  });

  it('is the middle of what each accepted card has cost, whatever the open ones have', () => {
    const b = emptyBoard();
    const late = add(b, 'release', '', 'small', '2026-11-09T12:00:00+03:00');
    const early = add(b, 'release', '', 'small', '2026-11-03T12:00:00+03:00');
    const middle = add(b, 'release', '', 'small', '2026-11-05T12:00:00+03:00');
    const [cheap, dear] = [add(b, 'release'), add(b, 'release')];
    const open = add(b, 'build');
    const l = ledger(session(late.id, 30), session(early.id, 10), session(middle.id, 20), session(cheap.id, 5), session(dear.id, 70), session(open.id, 99));
    expect(insights(b, l).usual).toBe(20);
  });

  it('two cards of a size are too few to be its usual cost', () => {
    const b = emptyBoard();
    for (let i = 0; i < 2; i++) add(b, 'release', '', 'full');
    for (let i = 0; i < 3; i++) add(b, 'release', '', 'small');
    const l = ledger(...[90, 90, 10, 10, 10].map((usd, i) => session(`K-00${i + 1}`, usd)));
    const usual = usualOf(economicsReport('shop', b, l, CONFIG));
    expect([usual({ track: 'full' }), usual({ track: 'small' })]).toEqual([null, 10]);
  });

  it('compares a card with its own size, and with nothing while its own has no history', () => {
    const b = emptyBoard();
    for (let i = 0; i < 3; i++) add(b, 'release', '', 'small');
    for (let i = 0; i < 3; i++) add(b, 'release', '', 'full');
    add(b, 'verify', '', 'full');
    add(b, 'verify', '', 'trivial');
    add(b, 'verify', '', 'small');
    const spend = [10, 10, 10, 40, 40, 40, 79, 60, 20];
    const l = ledger(...spend.map((usd, i) => session(`K-00${i + 1}`, usd)));
    const usual = usualOf(economicsReport('shop', b, l, CONFIG));
    expect([usual({ track: 'small' }), usual({ track: 'full' }), usual({ track: 'trivial' })]).toEqual([10, 40, null]);
    // 79 is not twice 40, and 60 has nothing to stand beside.
    expect(insights(b, l).above.map((x) => [x.card.id, x.usual, x.times])).toEqual([['K-009', 10, 2]]);
    // The first is the one that is above by more dollars, not by more times.
    const more = ledger(...l.sessions, session('K-007', 11));
    expect(insights(b, more).above.map((x) => [x.card.id, x.times])).toEqual([['K-007', 2.25], ['K-009', 2]]);
  });
});

describe('what was sent back', () => {
  it('counts every return of every card, wherever the card is now, newest first', () => {
    const b = emptyBoard();
    const back = (day: string, reason?: string) => ({ at: `2026-11-${day}T10:00:00+03:00`, from: 'verify' as const, to: 'build' as const, ...(reason ? { reason } : {}) });
    const cards = ['release', 'build', 'verify', 'inbox'].map((s) => add(b, s as StageId));
    cards[0]?.history.unshift(back('02'), back('04', 'No test'));
    cards[1]?.history.push(back('03', 'Wrong total'));
    // Accepted, then only the acceptance taken back.
    cards[2]?.history.push({ at: NOW, from: 'release', to: 'verify' });
    const [gone] = b.cards.splice(1, 1);
    b.trash.push({ ...gone, shelf: { at: NOW, from: 'build', reason: 'no' } });
    const p = returnsPicture(b);
    expect(p.list.map((x) => [x.card.id, x.nth, x.move.reason])).toEqual([['K-001', 2, 'No test'], ['K-002', 1, 'Wrong total'], ['K-001', 1, undefined]]);
    // The third one waits for a decision again.
    expect([p.cards, p.decided]).toEqual([2, 2]);
  });

  it('a return costs what was spent after it, until the next one, and stands on its own day', () => {
    const b = emptyBoard();
    const [twice, once, clean, waits] = [add(b, 'build'), add(b, 'release', '', 'small', '2026-11-09T12:00:00+03:00'), add(b, 'release', '', 'small', '2026-11-07T12:00:00+03:00'), add(b, 'verify')];
    const move = (day: string, from: StageId, to: StageId) => ({ at: `2026-11-${day}T12:00:00+03:00`, from, to });
    twice.history = [move('03', 'build', 'verify'), move('04', 'verify', 'build'), move('05', 'build', 'verify'), move('06', 'verify', 'build')];
    once.history = [move('06', 'build', 'verify'), move('07', 'verify', 'build'), move('08', 'build', 'verify'), move('09', 'verify', 'release')];
    clean.history = [move('06', 'build', 'verify'), move('07', 'verify', 'release')];
    // In Verify and never sent back, but nobody has said yet that it is good.
    waits.history = [move('06', 'build', 'verify')];
    const after = (card: string, usd: number, returned: number) => {
      const s = session(card, usd);
      return { ...s, key: `${s.key}-${returned}`, parts: s.parts.map((p) => ({ ...p, returned })) };
    };
    const l = ledger(session(twice.id, 10), after(twice.id, 3, 1), after(twice.id, 4, 2), session(once.id, 20), after(once.id, 5, 1), session(clean.id, 7));
    const report = economicsReport('shop', b, l, CONFIG);
    expect(report.cards.map((c) => [c.actual.api_usd, c.redone.map((x) => x.api_usd)])).toEqual([[17, [3, 4]], [25, [5]], [7, []], [0, []]]);
    const { step, total, buckets } = reworkOf(report, returnsPicture(b));
    expect([step, total]).toEqual(['day', { decided: 3, clean: 1, returns: 3, usd: 12, tokens: 12e6 }]);
    expect(buckets.filter((x) => x.decided + x.returns > 0).map((x) => [x.start.slice(8), x.decided, x.clean, x.returns, x.usd])).toEqual([['04', 1, 0, 1, 3], ['06', 0, 0, 1, 4], ['07', 2, 1, 1, 5]]);
    expect(reworkOf(report, returnsPicture(b), (id) => id === once.id).total).toEqual({ decided: 1, clean: 0, returns: 1, usd: 5, tokens: 5e6 });
  });

  it('nothing was decided: there is no time and no share, and not an error', () => {
    const b = emptyBoard();
    add(b, 'build');
    expect(reworkOf(economicsReport('shop', b, ledger(), CONFIG), returnsPicture(b))).toEqual({ step: 'day', total: { decided: 0, clean: 0, returns: 0, usd: 0, tokens: 0 }, buckets: [] });
  });
});

describe('what a card costs', () => {
  const of = (...prices: number[]) => {
    const b = emptyBoard();
    for (const _ of prices) add(b, 'release');
    const open = add(b, 'build');
    return economicsReport('shop', b, ledger(...prices.map((usd, i) => session(`K-00${i + 1}`, usd)), session(open.id, 50)), CONFIG);
  };

  it('the average, the half and nine of ten are of the accepted ones, and too few of them say nothing', () => {
    expect(pricesOf(of(1, 2, 3, 4, 90).cards)).toEqual({ cards: 5, mean: 20, usual: 3, high: 90, tokens: 20e6 });
    expect(pricesOf(of(1, 2, 3, 6).cards)).toEqual({ cards: 4, mean: null, usual: null, high: null, tokens: null });
    expect(pricesOf(of(194).cards)).toEqual({ cards: 1, mean: null, usual: null, high: null, tokens: null });
    // A column of the chart says what was accepted then, be it one card.
    expect(pricesOf(of(1, 2, 3, 6).cards, 1)).toMatchObject({ cards: 4, mean: 3, usual: 2.5, high: null });
  });

  it('by time a card stands on the day of its acceptance, what is not accepted on the days of the work', () => {
    const { step, buckets } = priceTimeOf(of(10, 30));
    expect(step).toBe('day');
    expect(buckets.filter((x) => x.cards > 0 || x.open > 0).map((x) => [x.start, x.cards, x.mean, x.open])).toEqual([['2026-11-04', 0, null, 50], ['2026-11-05', 2, 20, 0]]);
  });
});

describe('by time', () => {
  it('a week begins on Monday, in every year', () => {
    expect(['2026-11-02', '2026-11-08', '2027-01-03', '2026-12-31T23:00:00Z'].map(mondayOf)).toEqual(['2026-11-02', '2026-11-02', '2026-12-28', '2026-12-28']);
  });

  it('a night session belongs to the day on the clock of the person, and a long one to the day it ended', () => {
    vi.stubEnv('TZ', 'Europe/Moscow');
    try {
      const b = emptyBoard();
      // Sunday 22:30 in UTC is Monday 01:30 in Moscow.
      const night = { ...session(null, 5, '2026-11-08T22:30:00.000Z'), started_at: '2026-11-08T19:00:00.000Z' };
      const { time } = insights(b, { ...ledger(night), updated_at: '2026-11-20T10:00:00+03:00' });
      expect(time.buckets.filter((x) => x.usd > 0).map((x) => x.start)).toEqual(['2026-11-09']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a short time is told by days: from the first spend to the day of the count, the empty ones too', () => {
    const b = emptyBoard();
    add(b, 'release', '', 'small', '2026-11-05T12:00:00+03:00');
    add(b, 'release', '', 'small', '2026-11-20T12:00:00+03:00');
    const { time } = insights(b, { ...ledger(session('K-001', 5, '2026-11-05T10:00:00Z'), session('K-002', 7, '2026-11-19T10:00:00Z')), updated_at: '2026-11-21T10:00:00Z' });
    expect(time.step).toBe('day');
    expect([time.buckets[0]?.start, time.buckets.at(-1)?.start, time.buckets.length]).toEqual(['2026-11-05', '2026-11-21', 17]);
    expect(time.buckets.filter((x) => x.usd > 0 || x.accepted > 0)).toEqual([
      { start: '2026-11-05', usd: 5, api: 5, tokens: 5e6, accepted: 1, usual: 5 },
      { start: '2026-11-19', usd: 7, api: 7, tokens: 7e6, accepted: 0, usual: null },
      { start: '2026-11-20', usd: 0, api: 0, tokens: 0, accepted: 1, usual: 7 },
    ]);
  });

  it('a longer one by weeks and by months, and no spend is left out', () => {
    const of = (first: string, last: string) => insights(emptyBoard(), { ...ledger(session(null, 1, first), session(null, 2, last)), updated_at: last }).time;
    const weeks = of('2026-09-04T10:00:00Z', '2026-11-18T10:00:00Z');
    expect([weeks.step, weeks.buckets[0]?.start, weeks.buckets.at(-1)?.start, weeks.buckets.length]).toEqual(['week', '2026-08-31', '2026-11-16', 12]);
    const months = of('2025-12-31T10:00:00Z', '2026-11-18T10:00:00Z');
    expect([months.step, months.buckets[0]?.start, months.buckets.at(-1)?.start, months.buckets.length]).toEqual(['month', '2025-12-01', '2026-11-01', 12]);
    for (const time of [weeks, months]) expect(time.buckets.reduce((n, x) => n + x.usd, 0)).toBe(3);
  });

  it('one day of work is a week on the chart, and no work is nothing', () => {
    const { time } = insights(emptyBoard(), { ...ledger(session(null, 1, '2026-11-18T10:00:00Z')), updated_at: '2026-11-18T12:00:00Z' });
    expect([time.buckets.length, time.buckets.at(-1)]).toEqual([7, { start: '2026-11-18', usd: 1, api: 1, tokens: 1e6, accepted: 0, usual: null }]);
    expect(insights(emptyBoard(), { schema: 1, updated_at: '', sessions: [] }).time.buckets).toEqual([]);
    expect(MOST_DAYS).toBeGreaterThan(31);
  });

  it('is divided without a rest: the parts of a day are the sum of the day', () => {
    const b = emptyBoard();
    add(b, 'release', '', 'small', '2026-11-19T12:00:00+03:00');
    const report = economicsReport('shop', b, { ...ledger(session('K-001', 5, '2026-11-18T10:00:00Z'), session(null, 2, '2026-11-18T11:00:00Z'), session('K-001', 4, '2026-11-20T10:00:00Z')), updated_at: '2026-11-20T12:00:00Z' }, CONFIG);
    const { time } = insightsOf(report, '');
    const parts = spentBy(report, time, (x) => x.card ?? 'outside');
    expect([...parts.keys()].sort()).toEqual(['K-001', 'outside']);
    expect(time.buckets.map((_, i) => [...parts.values()].reduce((n, x) => n + (x[i] ?? 0), 0))).toEqual(time.buckets.map((x) => x.usd));
    expect(parts.get('K-001')?.slice(-3)).toEqual([5, 0, 4]);
    expect(report.weeks).toEqual([{ start: '2026-11-16', api_usd: 11 }]);
  });
});

it('what is done by subscription is counted, and is not paid by the token', () => {
  const day = '2026-11-18T10:00:00Z';
  const report = economicsReport('shop', emptyBoard(), { ...ledger(session(null, 5, day), { ...session('K-001', 2, day), billing_hint: 'subscription' }), updated_at: day }, CONFIG);
  const read = (n: number) => ({ kinds: { ...zeroTokens(), cache_read: n }, hole: false });
  expect(report.days).toEqual([
    { day: '2026-11-18', card: null, model: 'm', harness: 'claude-code', billing: 'api', api_usd: 5, tokens: 5e6, ...read(5e6) },
    { day: '2026-11-18', card: 'K-001', model: 'm', harness: 'claude-code', billing: 'subscription', api_usd: 2, tokens: 2e6, ...read(2e6) },
  ]);
  const { time } = insightsOf(report, '');
  expect(time.buckets.at(-1)).toMatchObject({ usd: 7, api: 5, tokens: 7e6 });
  const paid = spentBy(report, time, (x) => x.billing);
  expect(['api', 'subscription'].map((x) => paid.get(x)?.at(-1))).toEqual([5, 2]);
});

it('a model without a price has tokens on its day, and no week of its own', () => {
  const unknown = session(null, 3, '2026-11-18T10:00:00Z');
  (unknown.parts as { model: string }[])[0]!.model = 'unknown';
  const report = economicsReport('shop', emptyBoard(), ledger(unknown), CONFIG);
  expect(report.days).toMatchObject([{ model: 'unknown', api_usd: 0, tokens: 3e6 }]);
  expect(report.weeks).toEqual([]);
});

it('a sum at a glance has cents only where there is nothing else', () => {
  expect([0, 0.4, 12.6, 1136.8, null].map(formatUsdShort)).toEqual(['$0', '$0.40', '$13', '$1,137', '-']);
});

describe('only one time', () => {
  const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };
  const at = (month: string, day: string) => `2026-${month}-${day}T10:00:00Z`;

  it('the whole time is the whole report, and two halves of it add up', () => {
    const b = emptyBoard();
    add(b, 'release', 'Search');
    add(b, 'build');
    const l = ledger(session('K-001', 10, at('10', '20')), session('K-001', 4, at('11', '04'), 'output'), session('K-002', 3, at('11', '05'), 'input'), session(null, 2, at('10', '30')));
    const report = economicsReport('shop', b, l, CONFIG);
    const all = reportWithin(report, '2026-01-01', '2026-12-31');
    const plain = ({ total, unattributed, kinds, days, weeks, cards }: typeof report) => ({ total: total.api_usd, tokens: total.tokens, out: unattributed.api_usd, kinds, days, weeks, cards: cards.map((c) => [c.id, c.actual.api_usd, c.actual.paid_usd]) });
    expect(plain(all)).toEqual(plain(report));
    const [before, now] = [reportWithin(report, '2026-10-01', '2026-10-31'), reportWithin(report, NOVEMBER.from, NOVEMBER.to)];
    expect([before.total.api_usd, now.total.api_usd]).toEqual([12, 7]);
    expect([before.unattributed.api_usd, now.unattributed.api_usd]).toEqual([2, 0]);
    expect(now.cards.map((c) => c.actual.api_usd)).toEqual([4, 3]);
    expect(now.kinds).toEqual({ again: 0, fresh: 3, answers: 4 });
  });

  it('a model without a price leaves its hole in the days it worked on, and only there', () => {
    const b = emptyBoard();
    add(b, 'build');
    const odd = session('K-001', 3, at('10', '20'));
    const l = ledger({ ...odd, parts: odd.parts.map((p) => ({ ...p, model: 'unknown' })) }, session('K-001', 5, at('11', '04')));
    const report = economicsReport('shop', b, l, CONFIG);
    expect([report.total.unpriced, reportWithin(report, '2026-10-01', '2026-10-31').total.unpriced, reportWithin(report, NOVEMBER.from, NOVEMBER.to).total.unpriced]).toEqual([true, true, false]);
  });

  it('the parts say what was spent in it, and the forecast stays as it is', () => {
    const b = emptyBoard();
    for (let n = 0; n < 3; n += 1) add(b, 'release', 'Search');
    add(b, 'build', 'Checkout');
    const l = ledger(...['K-001', 'K-002', 'K-003'].map((id) => session(id, 10, at('10', '20'))), session('K-004', 4, at('10', '21')), session('K-004', 1, at('11', '04')));
    const report = economicsReport('shop', b, l, CONFIG);
    const [all, now] = [insightsOf(report, 'a'), insightsOf(report, 'a', NOVEMBER)];
    expect(now.ahead).toEqual(all.ahead);
    expect(now.sections.map((s) => [s.section, s.spent, s.cards])).toEqual([['Checkout', 1, 1]]);
    expect(Object.fromEntries(now.fates.map((f) => [f.id, f.usd]))).toMatchObject({ accepted: 0, open: 1 });
    // The columns stand for the whole of the time, the empty days too; a card is counted where it was accepted.
    expect(now.time.buckets).toHaveLength(30);
    expect(now.time.buckets.reduce((n, x) => n + x.usd, 0)).toBe(1);
    expect(now.time.buckets.reduce((n, x) => n + x.accepted, 0)).toBe(3);
  });

  it('a card has its whole price in the time it was accepted in, wherever the money was spent', () => {
    const b = emptyBoard();
    for (const accepted of ['2026-10-31', '2026-11-01', '2026-11-30', '2026-11-15', '2026-11-15', '2026-11-15']) add(b, 'release', '', 'small', `${accepted}T12:00:00+03:00`);
    const l = ledger(session('K-001', 99, at('10', '20')), session('K-002', 10, at('10', '20')), session('K-003', 20, at('11', '04')), session('K-004', 60, at('10', '01')), session('K-005', 70, at('10', '02')), session('K-006', 5, at('10', '02')));
    const report = economicsReport('shop', b, l, CONFIG);
    expect(report.cards.filter((c) => acceptedIn(c, NOVEMBER)).map((c) => c.id)).toEqual(['K-002', 'K-003', 'K-004', 'K-005', 'K-006']);
    expect([usualIn(report, NOVEMBER), usualIn(report, { from: '2026-10-01', to: '2026-10-31' })]).toEqual([20, null]);
    const { buckets } = priceTimeOf(report, NOVEMBER);
    expect(buckets.filter((x) => x.cards > 0).map((x) => [x.start, x.mean])).toEqual([['2026-11-01', 10], ['2026-11-15', 45], ['2026-11-30', 20]]);
  });

  it('a card that was ever sent back has not passed at the first try, in no time', () => {
    const b = emptyBoard();
    const [sent, clean] = [add(b, 'build'), add(b, 'release')];
    const move = (day: string, from: StageId, to: StageId) => ({ at: `2026-${day}T12:00:00+03:00`, from, to });
    sent.history = [move('10-29', 'build', 'verify'), move('10-30', 'verify', 'release'), move('11-04', 'release', 'build')];
    clean.history = [move('11-05', 'build', 'verify'), move('11-06', 'verify', 'release')];
    const report = economicsReport('shop', b, ledger(session(sent.id, 10)), CONFIG);
    const picture = returnsPicture(b);
    expect(reworkOf(report, picture, undefined, NOVEMBER).total).toMatchObject({ decided: 1, clean: 1, returns: 1 });
    expect(reworkOf(report, picture, undefined, { from: '2026-10-01', to: '2026-10-31' }).total).toMatchObject({ decided: 1, clean: 0, returns: 0 });
    expect(returnsWithin(picture, NOVEMBER)).toMatchObject({ cards: 1, decided: 1 });
    expect(reworkOf(report, picture, undefined, NOVEMBER).buckets).toHaveLength(30);
  });
});
