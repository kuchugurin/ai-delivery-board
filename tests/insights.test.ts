// What the Costs tab says: the parts add up to the whole, nothing is compared with too little history, a week has no gaps.
import { describe, expect, it } from 'vitest';
import { TOKEN_KINDS, economicsReport, formatUsdShort, mondayOf, zeroTokens } from '../src/domain/economics';
import type { EconomicsConfig, UsageLedger, UsageSession } from '../src/domain/economics';
import { WEEKS, insightsOf, usualOf } from '../src/domain/insights';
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
    add(b, 'release');
    add(b, 'inbox');
    expect(insights(b, ledger(session('K-001', 10)), 'x').ahead).toMatchObject({ usd: null, known: 1 });
  });

  it('tells reading the same context again from what is new and from the answers', () => {
    const l = ledger(session(null, 7), session(null, 2, undefined, 'cache_write_1h'), session(null, 1, undefined, 'input'), session(null, 4, undefined, 'output'));
    expect(insights(emptyBoard(), l).kinds).toEqual({ again: 7, fresh: 3, answers: 4 });
  });
});

describe('the usual cost', () => {
  it('says nothing until three cards are accepted', () => {
    const b = emptyBoard();
    add(b, 'release');
    add(b, 'release');
    add(b, 'verify');
    const i = insights(b, ledger(session('K-001', 1), session('K-002', 1), session('K-003', 90)));
    expect([i.usual, i.above]).toEqual([null, []]);
  });

  it('compares a card with its own size, and with every size while its own has no history', () => {
    const b = emptyBoard();
    for (let i = 0; i < 3; i++) add(b, 'release', '', 'small');
    for (let i = 0; i < 3; i++) add(b, 'release', '', 'full');
    add(b, 'verify', '', 'full');
    add(b, 'verify', '', 'trivial');
    add(b, 'verify', '', 'small');
    const spend = [10, 10, 10, 40, 40, 40, 79, 60, 20];
    const l = ledger(...spend.map((usd, i) => session(`K-00${i + 1}`, usd)));
    const usual = usualOf(economicsReport('shop', b, l, CONFIG));
    expect([usual({ track: 'small' }), usual({ track: 'full' }), usual({ track: 'trivial' })]).toEqual([10, 40, 25]);
    // 79 is not twice 40. The rest goes by how many dollars are above the usual, not by how many times.
    expect(insights(b, l).above.map((x) => [x.card.id, x.usual, x.times])).toEqual([['K-008', 25, 2.4], ['K-009', 10, 2]]);
  });
});

describe('by week', () => {
  it('a week begins on Monday, in every year', () => {
    expect(['2026-11-02', '2026-11-08', '2027-01-03', '2026-12-31T23:00:00Z'].map(mondayOf)).toEqual(['2026-11-02', '2026-11-02', '2026-12-28', '2026-12-28']);
  });

  it('starts with the first spend, keeps an empty week and ends with the week of the count', () => {
    const b = emptyBoard();
    add(b, 'release', '', 'small', '2026-11-05T12:00:00+03:00');
    add(b, 'release', '', 'small', '2026-11-20T12:00:00+03:00');
    const { weeks } = insights(b, ledger(session('K-001', 5), session('K-002', 7, '2026-11-19T10:00:00Z')));
    expect(weeks).toEqual([
      { start: '2026-11-02', usd: 5, accepted: 1 },
      { start: '2026-11-09', usd: 0, accepted: 0 },
      { start: '2026-11-16', usd: 7, accepted: 1 },
    ]);
  });

  it('shows no more than twelve, and nothing without spend', () => {
    const { weeks } = insights(emptyBoard(), ledger(session(null, 1, '2026-03-01T10:00:00Z'), session(null, 1, '2026-09-04T10:00:00Z'), session(null, 1)));
    expect(weeks).toHaveLength(WEEKS);
    expect(insights(emptyBoard(), { schema: 1, updated_at: '', sessions: [] }).weeks).toEqual([]);
  });
});

it('a sum at a glance has cents only where there is nothing else', () => {
  expect([0, 0.4, 12.6, 1136.8, null].map(formatUsdShort)).toEqual(['$0', '$0.40', '$13', '$1,137', '-']);
});
