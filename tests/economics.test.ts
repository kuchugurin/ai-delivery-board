// Card economics: prices, billing (subscription and API), splitting a session between cards, the forecast, the estimate.
import { describe, expect, it } from 'vitest';
import { Refusal, createCard, emptyBoard, moveCard, restoreCard, shelveCard, updateCard, validateBoard } from '../src/domain/board';
import type { Board, Gate } from '../src/domain/board';
import {
  MIN_HISTORY,
  againstSaved,
  economicsReport,
  forecastPhrase,
  forecastToSave,
  formatTokens,
  formatUsd,
  formatUsdAbout,
  formatUsdRange,
  priceTokens,
  resolveBilling,
  totalTokens,
  validateConfig,
  validateLedger,
  zeroTokens,
  remainingOf,
} from '../src/domain/economics';
import type { EconomicsConfig, Tokens, UsageLedger, UsageSession } from '../src/domain/economics';
import { setLangResolver } from '../src/i18n';
import { attribute, touchesIn } from '../server/usage/attribute';
import type { SessionTrace, TraceEvent } from '../server/usage/attribute';
import { HUMAN } from './helpers';

setLangResolver(() => 'ru');

const NOW = '2026-11-20T12:00:00+03:00';

const CONFIG: EconomicsConfig = {
  checked: '2026-01-01',
  models: {
    opus: { title: 'Opus', source: 't', input: 4, cache_write_5m: 5, cache_write_1h: 8, cache_read: 0.2, output: 20 },
    cheap: { title: 'Cheap', source: 't', input: 0.5, cache_write_5m: 0.5, cache_write_1h: 0.5, cache_read: 0.01, output: 1 },
  },
  agents: [
    { id: 'opus-sub', title: 'Opus · subscription', harness: 'claude-code', model: 'opus', billing: 'subscription' },
    { id: 'opus-api', title: 'Opus · API', harness: 'claude-code', model: 'opus', billing: 'api' },
    { id: 'cheap-api', title: 'Cheap · API', harness: 'opencode', model: 'cheap', billing: 'api' },
  ],
  billing_rules: [
    { harness: 'claude-code', projects: ['alpha'], from: '2026-11-15', billing: 'api' },
    { harness: 'claude-code', billing: 'subscription' },
    { harness: 'opencode', billing: 'auto' },
  ],
};

const tk = (p: Partial<Tokens>): Tokens => ({ ...zeroTokens(), ...p });

function session(key: string, parts: UsageSession['parts'], over: Partial<UsageSession> = {}): UsageSession {
  return { key, harness: 'claude-code', session: key, folder: 'alpha', started_at: '2026-11-10T10:00:00Z', ended_at: '2026-11-10T11:00:00Z', billing_hint: null, parts, ...over };
}

const ledger = (...sessions: UsageSession[]): UsageLedger => ({ schema: 1, updated_at: NOW, sessions });

describe('price and billing', () => {
  it('the price is per million of each token kind; a model without a price gives null, not zero', () => {
    const t = tk({ input: 1_000_000, cache_write_1h: 500_000, cache_read: 10_000_000, output: 100_000 });
    expect(priceTokens(t, CONFIG.models.opus)).toBeCloseTo(4 + 4 + 2 + 2, 6);
    expect(priceTokens(t, undefined)).toBeNull();
  });

  it('the first matching rule decides: project and date, then harness; auto takes the hint of the log, without one it is API', () => {
    const s = (harness: UsageSession['harness'], day: string, hint: UsageSession['billing_hint'] = null) => ({ harness, started_at: `${day}T10:00:00Z`, billing_hint: hint });
    expect(resolveBilling(CONFIG.billing_rules, s('claude-code', '2026-11-20'), 'opus', 'alpha')).toBe('api');
    expect(resolveBilling(CONFIG.billing_rules, s('claude-code', '2026-11-14'), 'opus', 'alpha')).toBe('subscription');
    expect(resolveBilling(CONFIG.billing_rules, s('claude-code', '2026-11-20'), 'opus', 'beta')).toBe('subscription');
    expect(resolveBilling(CONFIG.billing_rules, s('opencode', '2026-11-20', 'subscription'), 'cheap', 'alpha')).toBe('subscription');
    expect(resolveBilling(CONFIG.billing_rules, s('opencode', '2026-11-20'), 'cheap', 'alpha')).toBe('api');
    expect(resolveBilling([{ model: 'claude-*', billing: 'subscription' }], s('codex', '2026-11-20', 'api'), 'claude-opus-5-5', 'alpha')).toBe('subscription');
  });

  it('a rule ends with its last day', () => {
    const rules = [{ to: '2026-11-15', billing: 'subscription' as const }];
    const on = (day: string) => resolveBilling(rules, { harness: 'codex', started_at: `${day}T10:00:00Z`, billing_hint: null }, 'm', 'alpha');
    expect([on('2026-11-15'), on('2026-11-16')]).toEqual(['subscription', 'api']);
  });

  it('a subscription pays 0, API pays the price; a cost recorded by the harness is taken as is', () => {
    const l = ledger(
      session('a', [{ card: 'K-001', model: 'opus', messages: 3, tokens: tk({ output: 1_000_000 }), cost_usd: null }]),
      session('b', [{ card: 'K-001', model: 'opus', messages: 1, tokens: tk({ output: 1_000_000 }), cost_usd: null }], { started_at: '2026-11-20T10:00:00Z' }),
      session('c', [{ card: 'K-001', model: 'cheap', messages: 1, tokens: tk({ output: 1_000_000 }), cost_usd: 0.42 }], { harness: 'opencode', billing_hint: 'api' }),
    );
    const b = emptyBoard();
    createCard(b, { title: 'x', criteria: ['ok'] }, NOW);
    const r = economicsReport('alpha', b, l, CONFIG);
    const card = r.cards.find((c) => c.id === 'K-001');
    expect(card?.actual.lines.map((x) => [x.harness, x.model, x.billing, x.api_usd, x.paid_usd])).toEqual(
      expect.arrayContaining([
        ['claude-code', 'opus', 'subscription', 20, 0],
        ['claude-code', 'opus', 'api', 20, 20],
        ['opencode', 'cheap', 'api', 0.42, 0.42],
      ]),
    );
    expect(card?.actual.api_usd).toBeCloseTo(40.42, 6);
    expect(card?.actual.paid_usd).toBeCloseTo(20.42, 6);
    expect(card?.actual.sessions).toBe(3);
    expect(r.total.sessions).toBe(3);
  });

  it('a model without a price: the dollars are marked incomplete, the tokens are counted', () => {
    const r = economicsReport('alpha', emptyBoard(), ledger(session('a', [{ card: null, model: 'gpt-x', messages: 1, tokens: tk({ input: 5 }), cost_usd: null }])), CONFIG);
    expect(r.unattributed.unpriced).toBe(true);
    expect(r.unattributed.lines[0].api_usd).toBeNull();
    expect(totalTokens(r.total.tokens)).toBe(5);
    expect(r.total.unpriced).toBe(true);
  });
});

describe('splitting a session between cards', () => {
  const use = (at: string, model = 'opus', n = 1): TraceEvent => ({ at, kind: 'usage', model, tokens: tk({ output: n }), cost_usd: null });
  const touch = (at: string, card: string, tenant = 'alpha'): TraceEvent => ({ at, kind: 'touch', tenant, card });
  const trace = (events: TraceEvent[]): SessionTrace => ({ harness: 'claude-code', session: 's', cwd: '', started_at: events[0].at, ended_at: events[events.length - 1].at, billing_hint: null, events });
  const known = new Set(['alpha', 'beta']);
  const sums = (parts: ReturnType<typeof attribute>) => Object.fromEntries(parts.map((p) => [`${p.tenant}/${p.card}/${p.model}`, p.tokens.output]));

  it('tokens go to the next card touched; the tail goes to the last one', () => {
    const parts = attribute(trace([use('1', 'opus', 1), touch('2', 'K-001'), use('3', 'opus', 10), touch('4', 'K-001'), use('5', 'opus', 100), touch('6', 'K-002'), use('7', 'opus', 1000)]), 'alpha', known);
    expect(sums(parts)).toEqual({ 'alpha/K-001/opus': 11, 'alpha/K-002/opus': 1100 });
  });

  it('an answer that holds the API call itself goes to the card of that call', () => {
    const parts = attribute(trace([use('1', 'opus', 5), touch('1', 'K-003')]), 'alpha', known);
    expect(sums(parts)).toEqual({ 'alpha/K-003/opus': 5 });
  });

  it('a session without touches is outside the cards of its folder project; a folder without a board goes nowhere', () => {
    expect(sums(attribute(trace([use('1', 'opus', 5)]), 'alpha', known))).toEqual({ 'alpha/null/opus': 5 });
    expect(attribute(trace([use('1', 'opus', 5)]), null, known)).toEqual([]);
  });

  it('a touch of another project goes to its ledger; a name that is not said means the folder project, and a board that is not here is no touch', () => {
    const parts = attribute(trace([use('1', 'opus', 1), touch('2', 'K-009', 'beta'), use('3', 'opus', 2), touch('4', 'K-001', '$t')]), 'alpha', known);
    expect(sums(parts)).toEqual({ 'beta/K-009/opus': 1, 'alpha/K-001/opus': 2 });
    const tried = trace([use('1', 'opus', 1), touch('2', 'K-009', 'demo'), use('3', 'opus', 2), touch('4', 'K-001', 'alpha')]);
    expect(sums(attribute(tried, 'alpha', known))).toEqual({ 'alpha/K-001/opus': 3 });
    expect(sums(attribute(trace([use('1', 'opus', 1), touch('2', 'K-009', 'demo')]), 'alpha', known))).toEqual({ 'alpha/null/opus': 1 });
  });

  it('a connector is named after its project in its own way', () => {
    const names = new Set(['alpha', 'My Shop', 'One two', 'one-two']);
    expect(sums(attribute(trace([use('1', 'opus', 1), touch('2', 'K-002', 'my-shop')]), 'alpha', names))).toEqual({ 'My Shop/K-002/opus': 1 });
    expect(sums(attribute(trace([use('1', 'opus', 1), touch('2', 'K-002', 'one-two')]), 'alpha', names))).toEqual({ 'one-two/K-002/opus': 1 });
  });

  it('models and costs add up separately; an unknown cost is a part of its own and leaves the known money alone', () => {
    const events: TraceEvent[] = [
      { at: '1', kind: 'usage', model: 'cheap', tokens: tk({ output: 1 }), cost_usd: 0.1 },
      { at: '2', kind: 'usage', model: 'cheap', tokens: tk({ output: 1 }), cost_usd: 0.2 },
      { at: '3', kind: 'usage', model: 'opus', tokens: tk({ output: 1 }), cost_usd: null },
      { at: '3', kind: 'usage', model: 'cheap', tokens: tk({ output: 7 }), cost_usd: null },
      touch('4', 'K-001'),
    ];
    const parts = attribute(trace(events), 'alpha', known);
    expect(parts.filter((p) => p.model === 'cheap')).toMatchObject([{ messages: 2, cost_usd: 0.3 }, { messages: 1, cost_usd: null, tokens: { output: 7 } }]);
    expect(parts.find((p) => p.model === 'opus')?.cost_usd).toBeNull();
  });

  it('a touch is a card address in the text of a call, in any wrapping; the project name is decoded', () => {
    expect(touchesIn('curl -X POST "http://127.0.0.1:7771/api/tenants/shop/cards/K-242/move" -d @b.json')).toEqual([{ tenant: 'shop', card: 'K-242' }]);
    expect(touchesIn("Invoke-RestMethod 'http://localhost:7771/api/tenants/%D0%BF%D1%80/cards/K-001'")).toEqual([{ tenant: 'пр', card: 'K-001' }]);
    expect(touchesIn('GET /api/tenants/shop/board and /api/tenants/shop/journal')).toEqual([]);
  });
});

/** A board with accepted small-track cards that have spend, and one open card. */
function setup(accepted: number[], opts: { model?: string; harness?: UsageSession['harness'] } = {}): { b: Board; l: UsageLedger } {
  const b = emptyBoard();
  const sessions: UsageSession[] = [];
  accepted.forEach((millions, i) => {
    const c = createCard(b, { title: `done ${i}`, criteria: [{ text: 'ok', done: true }] }, NOW, HUMAN);
    moveCard(b, c.id, 'verify', null, NOW, HUMAN);
    moveCard(b, c.id, 'release', null, NOW, HUMAN);
    sessions.push(
      session(`s${i}`, [{ card: c.id, model: opts.model ?? 'opus', messages: 1, tokens: tk({ cache_read: millions * 990_000, output: millions * 10_000 }), cost_usd: null }], {
        harness: opts.harness ?? 'claude-code',
      }),
    );
  });
  createCard(b, { title: 'open', criteria: ['ok'] }, NOW);
  return { b, l: ledger(...sessions) };
}

describe('forecast', () => {
  const openCard = (b: Board, l: UsageLedger) => {
    const r = economicsReport('beta', b, l, CONFIG);
    return r.cards.find((c) => c.title === 'open')!;
  };

  it('an agent with its own history on the track gets its own median; the others get the median of everyone', () => {
    const { b, l } = setup([10, 20, 40]);
    const f = openCard(b, l).forecast;
    const sub = f.find((x) => x.agent === 'opus-sub')!;
    expect(sub.basis).toBe('agent_track');
    expect(sub.history).toBe(3);
    expect(totalTokens(sub.tokens)).toBe(20_000_000);
    expect(sub.paid_usd).toBe(0);
    expect(sub.api_usd).toBeCloseTo(19.8 * 0.2 + 0.2 * 20, 6);
    const api = f.find((x) => x.agent === 'opus-api')!;
    expect(api.paid_usd).toBeCloseTo(api.api_usd!, 9);
    const cheap = f.find((x) => x.agent === 'cheap-api')!;
    expect(cheap.basis).toBe('track');
    expect(cheap.api_usd).toBeCloseTo(19.8 * 0.01 + 0.2 * 1, 6);
  });

  it('says between what the middle half of those cards lies, at the price of each agent', () => {
    const { b, l } = setup([10, 20, 40]);
    const per = 0.99 * 0.2 + 0.01 * 20; // dollars per million tokens with opus
    const sub = openCard(b, l).forecast.find((x) => x.agent === 'opus-sub')!;
    expect(sub.low_usd).toBeCloseTo(15 * per, 6);
    expect(sub.high_usd).toBeCloseTo(30 * per, 6);
  });

  it('a forecast is never below every card it is made from', () => {
    const { b, l } = setup([1, 1, 1]);
    // Three cards of ten million, each almost all of one kind: the median of every kind alone is nearly nothing.
    const kinds = [{ cache_read: 10_000_000 }, { input: 10_000_000 }, { output: 10_000_000 }];
    l.sessions.forEach((s, i) => Object.assign(s.parts[0]!, { tokens: tk(kinds[i]!) }));
    expect(totalTokens(openCard(b, l).forecast[0]!.tokens)).toBeCloseTo(10_000_000, -1);
  });

  it('an agent that only helped has no history of its own', () => {
    const { b, l } = setup([10, 20, 40]);
    for (const s of l.sessions) (s.parts as UsageSession['parts'][number][]).push({ ...s.parts[0]!, model: 'cheap', tokens: tk({ output: 100 }) });
    const f = openCard(b, l).forecast;
    expect(f.find((x) => x.agent === 'cheap-api')!.basis).toBe('track');
    expect(totalTokens(f.find((x) => x.agent === 'opus-sub')!.tokens)).toBeCloseTo(20_000_100, -1);
  });

  it(`fewer than ${MIN_HISTORY} accepted cards of the size: no forecast, however many there are of another size`, () => {
    for (const accepted of [[], [10], [10, 20]]) {
      const { b, l } = setup(accepted);
      expect([accepted.length, openCard(b, l).forecast]).toEqual([accepted.length, []]);
    }
    const { b, l } = setup([10, 20, 30, 40]);
    expect(openCard(b, l).forecast[0]!.basis).toBe('agent_track');
    b.cards.find((c) => c.title === 'open')!.track = 'full';
    expect(openCard(b, l).forecast).toEqual([]);
  });

  it('a forecast that an older board made from cards of every size is not shown and not counted with, and stays in the file', () => {
    const { b, l } = setup([10]);
    const open = b.cards.find((c) => c.title === 'open')!;
    open.stage = 'build';
    open.forecast = { at: NOW, basis: 'all', track: 'small', cards: 1, tokens: { about: 317_000_000, low: null, high: null }, usd: { about: 194, low: null, high: null } };
    expect(openCard(b, l)).toMatchObject({ forecast: [], saved: null });
    expect(validateBoard(b)).toEqual([]);
    expect(open.forecast.cards).toBe(1);
    // When there is enough to go by, the card gets a forecast like any other.
    const more = setup([10, 20, 40]);
    more.b.cards.find((c) => c.title === 'open')!.forecast = open.forecast;
    expect(openCard(more.b, more.l)).toMatchObject({ saved: null, forecast: expect.arrayContaining([expect.objectContaining({ basis: 'agent_track', history: 3 })]) });
  });

  it('an estimate on the card beats the history and is split by the token mix of the track', () => {
    const { b, l } = setup([10, 20, 40]);
    const open = b.cards.find((c) => c.title === 'open')!;
    updateCard(b, open.id, { estimate_tokens: 100_000_000 }, NOW);
    const f = openCard(b, l).forecast.find((x) => x.agent === 'opus-api')!;
    expect(f.basis).toBe('manual');
    expect(totalTokens(f.tokens)).toBe(100_000_000);
    expect(f.tokens.cache_read).toBe(99_000_000);
    expect(f.api_usd).toBeCloseTo(99 * 0.2 + 1 * 20, 6);
  });

  it('coming back from the archive or from Retro is not a second acceptance', () => {
    const { b, l } = setup([10]);
    const later = '2027-02-01T10:00:00+03:00';
    moveCard(b, 'K-001', 'retro', null, later, HUMAN);
    moveCard(b, 'K-001', 'release', null, later, HUMAN);
    shelveCard(b, 'K-001', 'archive', null, later, HUMAN);
    restoreCard(b, 'K-001', later, HUMAN);
    expect(economicsReport('beta', b, l, CONFIG).cards.find((c) => c.id === 'K-001')!.accepted_at).toBe(NOW);
  });

  it('accepted and trashed cards have no forecast; the archive is history too; a deleted card with spend is visible', () => {
    const { b, l } = setup([10, 20, 40]);
    shelveCard(b, 'K-001', 'archive', null, NOW, HUMAN);
    shelveCard(b, b.cards.find((c) => c.title === 'open')!.id, 'trash', 'not needed', NOW);
    const extra = ledger(...l.sessions, session('ghost', [{ card: 'K-777', model: 'opus', messages: 1, tokens: tk({ output: 1 }), cost_usd: null }]));
    const r = economicsReport('beta', b, extra, CONFIG);
    expect(r.cards.find((c) => c.id === 'K-001')).toMatchObject({ place: 'archive', forecast: [] });
    expect(r.cards.find((c) => c.title === 'open')).toMatchObject({ place: 'trash', forecast: [] });
    expect(r.cards.find((c) => c.id === 'K-777')).toMatchObject({ place: null });
    expect(r.tracks.find((t) => t.track === 'small')).toMatchObject({ cards: 3, median_tokens: 20_000_000 });
  });
});

describe('the forecast a card keeps', () => {
  const LATER = '2026-11-25T09:00:00+03:00';
  /** The gate as the server builds it. */
  const gate = (l: UsageLedger, over: Partial<Gate> = {}): Gate => ({ ...HUMAN, forecast: (b, c) => forecastToSave('beta', b, c, l, CONFIG, NOW), ...over });
  const open = (b: Board) => b.cards.find((c) => c.title === 'open')!;

  it('is written at the first entry into Build, whoever moves the card, and says what it is made from', () => {
    for (const actor of ['human', 'agent'] as const) {
      const { b, l } = setup([10, 20, 30, 40, 50]);
      moveCard(b, open(b).id, 'plan', null, NOW, gate(l, { actor }));
      expect(open(b).forecast).toBeUndefined();
      moveCard(b, open(b).id, 'build', null, NOW, gate(l, { actor }));
      expect(open(b).forecast).toEqual({
        at: NOW, basis: 'track', track: 'small', cards: 5,
        tokens: { about: 30_000_000, low: 20_000_000, high: 40_000_000 },
        usd: { about: 11.94, low: 7.96, high: 15.92 },
      });
      expect(validateBoard(b)).toEqual([]);
    }
  });

  it('an edit that moves the card writes it too, from what the card says after the edit', () => {
    const { b, l } = setup([10, 20, 40]);
    updateCard(b, open(b).id, { stage: 'build', estimate_tokens: 100_000_000 }, NOW, gate(l));
    expect(open(b).forecast).toMatchObject({ basis: 'manual', cards: 0, tokens: { about: 100_000_000, low: null, high: null }, usd: { about: 39.8, low: null, high: null } });
  });

  it('neither a return, nor new history, nor a new estimate changes it', () => {
    const { b, l } = setup([10, 20, 40]);
    const id = open(b).id;
    moveCard(b, id, 'build', null, NOW, gate(l));
    const first = structuredClone(open(b).forecast);
    moveCard(b, id, 'verify', null, LATER, gate(l));
    const more = ledger(...l.sessions, session('more', [{ card: 'K-001', model: 'opus', messages: 1, tokens: tk({ output: 900_000_000 }), cost_usd: null }]));
    moveCard(b, id, 'build', null, LATER, gate(more, { reason: 'Found 38 of 40' }));
    updateCard(b, id, { estimate_tokens: 5_000_000 }, LATER, gate(more));
    moveCard(b, id, 'plan', null, LATER, gate(more));
    moveCard(b, id, 'build', null, LATER, gate(more));
    expect(open(b).forecast).toEqual(first);
  });

  it('a card that had started before the board kept forecasts stays without one', () => {
    const { b, l } = setup([10, 20, 40]);
    const id = open(b).id;
    moveCard(b, id, 'build', null, NOW, HUMAN);
    moveCard(b, id, 'plan', null, LATER, gate(l));
    moveCard(b, id, 'build', null, LATER, gate(l));
    expect(open(b).forecast).toBeUndefined();
    // Work that went past Build was done already: a forecast would come after the fact.
    const past = setup([10, 20, 40]);
    moveCard(past.b, open(past.b).id, 'verify', null, NOW, gate(past.l));
    moveCard(past.b, open(past.b).id, 'build', null, LATER, gate(past.l, { reason: 'Redo it' }));
    expect(open(past.b).forecast).toBeUndefined();
  });

  it('nothing to make it from, or too few cards of its size: the card starts without one', () => {
    for (const [accepted, track] of [[[], 'small'], [[10, 20], 'small'], [[10, 20, 30, 40], 'trivial']] as const) {
      const { b, l } = setup([...accepted]);
      open(b).track = track;
      moveCard(b, open(b).id, 'build', null, NOW, gate(l));
      expect(open(b)).toMatchObject({ stage: 'build' });
      expect([accepted.length, 'forecast' in open(b)]).toEqual([accepted.length, false]);
    }
  });

  it('nobody writes it by hand, not even a human', () => {
    const { b } = setup([]);
    const write = () => updateCard(b, open(b).id, { forecast: null }, NOW, HUMAN);
    expect(write).toThrow(expect.objectContaining({ code: 'unknown_field' }));
  });

  it('a model without a price: the tokens are kept, the dollars come only from cards that have them', () => {
    const { b, l } = setup([10, 20, 40], { model: 'unknown' });
    expect(forecastToSave('beta', b, open(b), l, CONFIG, NOW)).toMatchObject({ tokens: { about: 20_000_000 }, usd: null });
    // One card with a price is no median either.
    Object.assign(l.sessions[0]!.parts[0]!, { model: 'opus' });
    expect(forecastToSave('beta', b, open(b), l, CONFIG, NOW)).toMatchObject({ cards: 3, usd: null });
  });

  it('the report shows it, also after acceptance, and the open work is counted from it', () => {
    const { b, l } = setup([10, 20, 40]);
    const id = open(b).id;
    moveCard(b, id, 'build', null, NOW, gate(l));
    const more = ledger(...l.sessions, session('more', [{ card: 'K-001', model: 'opus', messages: 1, tokens: tk({ output: 900_000_000 }), cost_usd: null }]));
    const now = economicsReport('beta', b, more, CONFIG).cards.find((c) => c.id === id)!;
    expect(now.saved?.tokens.about).toBe(20_000_000);
    expect(now.forecast[0]).toMatchObject({ basis: 'saved', history: 3 });
    expect(totalTokens(now.forecast[0]!.tokens)).toBeCloseTo(20_000_000, -1);
    updateCard(b, id, { criteria: [{ text: 'ok', done: true }] }, NOW, HUMAN);
    moveCard(b, id, 'verify', null, NOW, HUMAN);
    moveCard(b, id, 'release', null, NOW, HUMAN);
    expect(economicsReport('beta', b, more, CONFIG).cards.find((c) => c.id === id)).toMatchObject({ forecast: [], saved: { cards: 3 } });
  });

  it('what came out is held against the middle half', () => {
    const span = (about: number, low: number | null, high: number | null) => ({ about, low, high });
    const saved = { at: NOW, basis: 'track' as const, track: 'small' as const, cards: 5, tokens: span(20, 10, 40), usd: span(14, 8, 23) };
    const spent = (api_usd: number, unpriced = false, n = 100) => ({ tokens: tk({ input: n }), api_usd, unpriced });
    expect([7.9, 8, 23, 23.1].map((n) => againstSaved(saved, spent(n)))).toEqual(['below', 'usual', 'usual', 'above']);
    // Dollars with a hole in them are not compared; the tokens are.
    expect(againstSaved(saved, spent(9, true))).toBe('above');
    expect(againstSaved(saved, spent(0, false, 0))).toBeNull();
    expect(againstSaved({ ...saved, usd: span(14, null, null) }, spent(9))).toBeNull();
  });

  it('is written roughly, because it is not known better', () => {
    expect([0.4, 1.46, 8.3, 14.05, 137, 1137].map(formatUsdAbout)).toEqual(['$0,40', '$1,5', '$8', '$14', '$140', '$1\u00a0100']);
    expect(formatUsdRange(7.6, 23.4)).toBe('$8-23');
    expect(formatUsdRange(8.1, 8.3)).toBe('$8');
    // Both ends are equally rough.
    expect([formatUsdRange(2.3, 6), formatUsdRange(84, 212), formatUsdRange(0.4, 1.2)]).toEqual(['$2-6', '$80-210', '$0,4-1,2']);
    expect(formatUsdRange(null, null)).toBeNull();
    const span = { about: 38_500_000, low: 20_000_000, high: 60_000_000 };
    expect(forecastPhrase({ tokens: span, usd: { about: 14.05, low: 7.6, high: 23.4 } })).toBe('около $14, обычно $8-23');
    expect(forecastPhrase({ tokens: span, usd: null })).toBe('около 38,5 млн токенов');
  });
});

describe('the estimate on a card', () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      if (e instanceof Refusal) return e.code;
      throw e;
    }
    return 'ok';
  };

  it('a whole number of tokens or null; zero means "no estimate"; the field is optional in the file', () => {
    const b = emptyBoard();
    const c = createCard(b, { title: 'x', estimate_tokens: 5_000_000 }, NOW);
    expect(c.estimate_tokens).toBe(5_000_000);
    const plain = createCard(b, { title: 'y' }, NOW);
    expect('estimate_tokens' in plain).toBe(false);
    expect(updateCard(b, c.id, { estimate_tokens: 0 }, NOW).estimate_tokens).toBeNull();
    expect(code(() => updateCard(b, c.id, { estimate_tokens: -1 }, NOW))).toBe('invalid_estimate');
    expect(code(() => updateCard(b, c.id, { estimate_tokens: 1.5 }, NOW))).toBe('invalid_estimate');
    expect(code(() => updateCard(b, c.id, { estimate_tokens: '10' }, NOW))).toBe('invalid_estimate');
    expect(validateBoard(b)).toEqual([]);
    const broken = JSON.parse(JSON.stringify(b));
    broken.cards[0].estimate_tokens = -5;
    expect(validateBoard(broken).join(' ')).toContain('estimate_tokens');
  });
});

describe('files', () => {
  it('config/economics.example.json passes the check', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const raw = JSON.parse(readFileSync(resolve(__dirname, '../config/economics.example.json'), 'utf8'));
    expect(validateConfig(raw)).toEqual([]);
    for (const a of raw.agents) expect(raw.models[a.model], `price of the model of agent ${a.id}`).toBeDefined();
  });

  it('the ledger check catches damage', () => {
    expect(validateLedger(ledger(session('a', [])))).toEqual([]);
    const bad = JSON.parse(JSON.stringify(ledger(session('a', [{ card: 'K-1', model: 'm', messages: 1, tokens: tk({}), cost_usd: null }]))));
    bad.sessions[0].parts[0].tokens.output = -1;
    bad.sessions[0].harness = 'cursor';
    expect(validateLedger(bad).length).toBe(2);
  });

  it('numbers read in Russian', () => {
    expect(formatTokens(175_312_000)).toBe('175 млн');
    expect(formatTokens(1_250_000)).toBe('1,3 млн');
    expect(formatTokens(48_200)).toBe('48 тыс');
    expect(formatUsd(12.4)).toBe('$12,40');
    expect(formatUsd(0.001)).toBe('<$0,01');
    expect(formatUsd(null)).toBe('-');
  });

  it('and in English', () => {
    setLangResolver(() => 'en');
    try {
      expect(formatTokens(175_312_000)).toBe('175M');
      expect(formatTokens(1_250_000)).toBe('1.3M');
      expect(formatTokens(48_200)).toBe('48K');
      expect(formatUsd(12.4)).toBe('$12.40');
      expect(formatUsd(0.001)).toBe('<$0.01');
    } finally {
      setLangResolver(() => 'ru');
    }
  });
});

it('counts only what is left of a forecast, and nothing for a card over it', () => {
  const tokens = (n: number) => ({ input: n, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0, output: 0 });
  const forecast = { agent: 'a', tokens: tokens(100), basis: 'track' as const, history: 3, api_usd: 10, low_usd: 5, high_usd: 20, paid_usd: 0 };
  const spent = (n: number) => ({ actual: { tokens: tokens(n), sessions: 1, api_usd: 1, paid_usd: 0, unpriced: false, lines: [] } });
  expect(remainingOf(spent(0), forecast)).toEqual({ tokens: 100, api_usd: 10 });
  expect(remainingOf(spent(25), forecast)).toEqual({ tokens: 75, api_usd: 7.5 });
  expect(remainingOf(spent(250), forecast)).toEqual({ tokens: 0, api_usd: 0 });
  expect(remainingOf(spent(25), { ...forecast, api_usd: null })).toEqual({ tokens: 75, api_usd: null });
  expect(remainingOf(spent(0), { ...forecast, tokens: tokens(0) })).toEqual({ tokens: 0, api_usd: 0 });
});
