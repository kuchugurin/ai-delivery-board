// "My costs": all the projects of one person together. The sums are those of the projects, a price holds from its day on, a subscription is paid for by
// days, and of the work outside the projects only the number of tokens is kept.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCard, emptyBoard } from '../src/domain/board';
import type { Board, StageMove } from '../src/domain/board';
import { economicsReport, zeroTokens } from '../src/domain/economics';
import type { Billing, EconomicsConfig, HarnessId, UsageLedger, UsageSession } from '../src/domain/economics';
import { FEW, bookOf, groupBy, spendingOf } from '../src/domain/spending';
import type { Book } from '../src/domain/spending';
import { createApiHandler } from '../server/api';
import { BoardDb } from '../server/db';
import { Prices } from '../server/prices';
import { Store } from '../server/store';
import { collectUsage } from '../server/usage/collect';
import { asHuman, http, signedIn } from './helpers';

const price = (usd: number) => ({ title: 'Model M', source: 'test', input: usd, cache_write_5m: usd, cache_write_1h: usd, cache_read: usd, output: usd });
const CONFIG: EconomicsConfig = { checked: '2026-12-01', models: { m: price(1) }, agents: [], billing_rules: [] };
let n = 0;
/** At a dollar for a million tokens: so many dollars, so many million tokens. */
const session = (card: string | null, usd: number, day: string, billing: Billing = 'api', harness: HarnessId = 'claude-code', model = 'm'): UsageSession => ({
  key: `${harness}:${++n}`, harness, session: String(n), folder: 'shop', started_at: `${day}T09:00:00+05:00`, ended_at: `${day}T10:00:00+05:00`, billing_hint: billing,
  parts: [{ card, model, messages: 1, tokens: { ...zeroTokens(), input: usd * 1e6 }, cost_usd: null }],
});
const ledger = (...sessions: UsageSession[]): UsageLedger => ({ schema: 1, updated_at: '2026-12-20T12:00:00+05:00', sessions });
const move = (at: string, from: StageMove['from'], to: StageMove['to']): StageMove => ({ at, from, to });
/** Cards with their acceptance day, or `null` for one still in Build. */
function board(...accepted: (string | null)[]): Board {
  const b = emptyBoard();
  for (const day of accepted) {
    const card = createCard(b, { title: `Card ${b.next_number}`, criteria: ['ok'] }, '2026-10-01T10:00:00+05:00');
    card.stage = day === null ? 'build' : 'release';
    if (day !== null) card.history = [move(`${day}T12:00:00+05:00`, 'verify', 'release')];
  }
  return b;
}
const book = (parts: Record<string, [Board, UsageLedger]>, rest: Partial<Book> = {}, config = CONFIG): Book =>
  bookOf(Object.entries(parts).map(([name, [b, l]]) => economicsReport(name, b, l, config)), { today: '2026-12-20', unread: [], loose: [], subscriptions: [], ...rest });
const MONTH = { days: 30, project: null };

describe('all the projects together', () => {
  const two = book({
    shop: [board('2026-12-10', null), ledger(session('K-001', 9, '2026-12-05'), session('K-002', 4, '2026-12-19', 'subscription'), session(null, 2, '2026-12-19'), session('K-001', 5, '2026-10-24'))],
    site: [board('2026-11-01'), ledger(session('K-001', 3, '2026-12-01', 'subscription', 'codex'), session('K-001', 7, '2026-11-02'))],
  });
  const now = spendingOf(two, MONTH);

  it('the sums of projects, tasks and days are the same sum', () => {
    expect(now.total).toMatchObject({ usd: 18, api: 11, tokens: 18e6, accepted: 1 });
    expect(now.projects.map((p) => [p.name, p.now.usd, p.accepted])).toEqual([['shop', 15, 1], ['site', 3, 0]]);
    expect(now.buckets.reduce((s, b) => s + b.usd, 0)).toBe(18);
    expect(now.tasks.map((x) => [x.project, x.card.id, x.now.usd, x.fate])).toEqual([['shop', 'K-001', 9, 'accepted'], ['shop', 'K-002', 4, 'open'], ['site', 'K-001', 3, 'accepted']]);
    expect(groupBy(now.rows, (r) => r.harness).map((g) => [g.id, g.now.usd])).toEqual([['claude-code', 15], ['codex', 3]]);
    // All the time is what the pages of the projects show.
    const all = spendingOf(two, { days: null, project: null });
    expect(all.total.usd).toBe(30);
    expect(all.from).toBe('2026-10-24');
    expect(all.before).toBeNull();
  });
  it('the time before it is there only when the work filled it', () => {
    expect(now.before).toMatchObject({ usd: 12, accepted: 1 });
    const later = book({ shop: [board('2026-12-10'), ledger(session('K-001', 9, '2026-12-05'), session('K-001', 5, '2026-10-30'))] });
    expect(spendingOf(later, MONTH)).toMatchObject({ total: { usd: 9 }, before: null });
    expect(spendingOf(two, { days: 90, project: null }).before).toBeNull();
  });
  it('a span of the calendar begins with its first day, and stands beside the same days of the one before', () => {
    const month = spendingOf(two, { days: 'month', project: null });
    expect([month.from, month.total.usd, month.before?.usd]).toEqual(['2026-12-01', 18, 7]);
    const site = spendingOf(book({ site: [board('2026-11-01'), ledger(session('K-001', 3, '2026-12-01'), session('K-001', 7, '2026-11-02'), session('K-001', 8, '2026-11-25'))] }), { days: 'month', project: null });
    expect([site.total.usd, site.before?.usd]).toEqual([3, 7]); // the 25th of November is later in its month than today
  });
  it('one project narrows the work, and the list of projects stays', () => {
    const site = spendingOf(two, { days: 30, project: 'site' });
    expect(site.total).toMatchObject({ usd: 3, accepted: 0 });
    expect(site.tasks.map((x) => x.project)).toEqual(['site']);
    expect(site.projects).toHaveLength(2);
    expect(site.bound).toBeNull();
  });
});

describe('the price of a task', () => {
  const of = (accepted: number) => {
    const cards = Array.from({ length: accepted }, () => '2026-12-10');
    return spendingOf(book({ shop: [board(...cards, null), ledger(...cards.map((_, i) => session(`K-00${i + 1}`, 10, '2026-12-08')), session(`K-00${accepted + 1}`, 6, '2026-12-12'), session(null, 4, '2026-12-12'))] }), MONTH).price;
  };
  it('all the spend of the time for one accepted task, and a dash when there are fewer than five of them', () => {
    expect(FEW).toBe(5);
    expect(of(4)).toMatchObject({ each: null, accepted: 4, mean: null, usual: null, open: 6 });
    expect(of(5)).toMatchObject({ each: 12, accepted: 5, mean: 10, usual: 10, open: 6, waiting: 0 });
  });
  it('a task counts whole, also what was spent on it before this time', () => {
    const ids = ['K-001', 'K-002', 'K-003', 'K-004', 'K-005'];
    const b = book({ shop: [board(...ids.map(() => '2026-12-10')), ledger(...ids.flatMap((id) => [session(id, 10, '2026-12-08'), session(id, 30, '2026-10-08')]))] });
    const now = spendingOf(b, MONTH);
    expect(now).toMatchObject({ total: { usd: 50 }, price: { mean: 40, usual: 40 } });
    // On the chart stands what was accepted on that day.
    expect(now.buckets.map((x) => x.usual).filter((x) => x !== null)).toEqual([40]);
  });
});

describe('what the subscription costs', () => {
  const parts = { shop: [board(), ledger(session(null, 100, '2026-12-05', 'subscription'), session(null, 40, '2026-11-10', 'subscription'))] as [Board, UsageLedger] };
  const feeOf = (history: { since: string; value: number }[], days: number | null) => spendingOf(book(parts, { subscriptions: [{ harness: 'claude-code', history }] }), { days, project: null }).money;

  it('a day costs its part of the month', () => {
    // The last ten days: 10 of the 31 days of December.
    expect(feeOf([{ since: '', value: 310 }], 10).programs).toMatchObject([{ harness: 'claude-code', month: 310, work: 0, api: 0 }]);
    expect(feeOf([{ since: '', value: 310 }], 10).real).toBeCloseTo(100, 6);
    // All the time begins with the first work: 21 days of November and 20 of December.
    expect(feeOf([{ since: '', value: 310 }], null).real).toBeCloseTo((310 * 21) / 30 + 200, 6);
  });
  it('a new price leaves the days before it alone', () => {
    const was = feeOf([{ since: '', value: 310 }], 10).real ?? 0;
    const now = feeOf([{ since: '2026-12-16', value: 620 }, { since: '', value: 310 }], 10).real ?? 0;
    expect(now - was).toBeCloseTo((310 / 31) * 5, 6);
  });
  it('without a price nothing is made up, and 0 is a price', () => {
    expect(feeOf([], 30)).toMatchObject({ real: null, programs: [{ fee: null, month: null, work: 100 }] });
    expect(feeOf([{ since: '2026-12-06', value: 310 }], 30)).toMatchObject({ real: null, programs: [{ fee: null, month: 310 }] });
    expect(feeOf([{ since: '', value: 0 }], 30)).toMatchObject({ real: 0, programs: [{ fee: 0, month: 0 }] });
  });
});

it('the price of a subscription is divided by the tokens between the projects and the work outside them', () => {
  // Ten days of December cost 100. In them 100 million tokens in the project and 300 outside; the other program and the days before do not count.
  const parts = { shop: [board(), ledger(session(null, 100, '2026-12-15', 'subscription'))] as [Board, UsageLedger] };
  const loose = [{ day: '2026-12-16', harness: 'claude-code', tokens: 300e6 }, { day: '2026-12-16', harness: 'codex', tokens: 900e6 }, { day: '2026-11-01', harness: 'claude-code', tokens: 900e6 }];
  const { money } = spendingOf(book(parts, { loose, subscriptions: [{ harness: 'claude-code', history: [{ since: '2026-12-01', value: 310 }] }] }), { days: 10, project: null });
  expect(money.programs.map((p) => [p.harness, p.fee, p.outside])).toEqual([['claude-code', 25, 75]]);
  expect([money.outside, money.real]).toEqual([75, 100]);
  expect(spendingOf(book(parts, { loose }), { days: 10, project: null }).money).toMatchObject({ outside: 0, real: null }); // no price, nothing is made up
});

it('the part of the work that is known counts the tokens outside the projects too', () => {
  const b = book({ shop: [board(null), ledger(session('K-001', 6, '2026-12-05'), session(null, 2, '2026-12-05'))] }, { loose: [{ day: '2026-12-06', harness: 'claude-code', tokens: 2e6 }, { day: '2026-10-06', harness: 'claude-code', tokens: 50e6 }] });
  expect(spendingOf(b, MONTH).bound).toEqual({ project: 0.8, task: 0.6 });
  expect(spendingOf(book({}), MONTH).bound).toBeNull();
});

describe('what the prices were', () => {
  let time: Date;
  let db: BoardDb;
  let prices: Prices;
  beforeEach(() => {
    time = new Date(2026, 11, 1, 12);
    db = new BoardDb();
    prices = new Prices(db, () => time);
  });
  afterEach(() => db.close());
  const later = (day: number, hour = 12) => (time = new Date(2026, 11, day, hour));
  const work = ledger(session(null, 10, '2026-12-01'), session(null, 10, '2026-12-05'));
  const cost = (usd: number) => economicsReport('shop', emptyBoard(), work, prices.dated({ ...CONFIG, models: { m: price(usd) } }, work)).total.api_usd;

  it('a new price in the file begins on the day it is seen, and the past keeps its sums', () => {
    expect(cost(1)).toBe(20);
    later(5);
    expect(cost(3)).toBe(40);
    later(9);
    expect(cost(3)).toBe(40);
    expect(cost(7)).toBe(40);
    expect(prices.history(CONFIG).history?.m?.map((x) => [x.since, x.value.input])).toEqual([['2026-12-09', 7], ['2026-12-05', 3], ['', 1]]);
  });
  it('a slip put right within a day leaves no trace', () => {
    expect(cost(100)).toBe(2000);
    later(1, 20);
    expect(cost(1)).toBe(20);
    expect(prices.history(CONFIG).history?.m).toHaveLength(1);
  });
  it('nothing is kept while there is nothing to count', () => {
    prices.dated(CONFIG, ledger());
    expect(db.all('SELECT * FROM model_prices')).toEqual([]);
  });
  it('a subscription: the first price is for always, the next from today, the past stays', () => {
    const now = () => prices.subscriptions()[0]?.history;
    prices.setSubscription('claude-code', 100, undefined);
    expect(now()).toEqual([{ since: '', value: 100 }]);
    later(1, 20);
    prices.setSubscription('claude-code', 110, undefined); // a slip
    expect(now()).toEqual([{ since: '', value: 110 }]);
    later(10);
    prices.setSubscription('claude-code', 200, undefined);
    prices.setSubscription('claude-code', 0, '2027-01-01');
    expect(now()).toEqual([{ since: '2027-01-01', value: 0 }, { since: '2026-12-10', value: 200 }, { since: '', value: 110 }]);
    later(15);
    expect(() => prices.setSubscription('claude-code', 300, '2026-12-03')).toThrow(/have a price already/);
    for (const bad of [['hermes', 1], ['codex', -1], ['codex', '5'], ['codex', NaN], ['codex', null]] as const) expect(() => prices.setSubscription(bad[0], bad[1], undefined)).toThrow(/number of dollars/);
    for (const day of ['soon', '2026-13-01', '2030-01-01', 5]) expect(() => prices.setSubscription('codex', 1, day)).toThrow(/Since which day/);
  });
  it('the price of a subscription says how the program is paid, where the log is silent and no closer rule knows better', () => {
    const silent = (day: string): UsageSession => ({ ...session(null, 1, day), billing_hint: null });
    const rules = (): EconomicsConfig => prices.history({ ...CONFIG, billing_rules: [{ harness: 'claude-code', projects: ['site'], billing: 'api' }, { harness: 'claude-code', billing: 'api' }] });
    const api = (project: string, ...sessions: UsageSession[]) => economicsReport(project, emptyBoard(), ledger(...sessions), rules()).total.paid_usd;
    expect(api('shop', silent('2026-11-01'))).toBe(1);
    prices.setSubscription('claude-code', 100, '2026-11-10');
    later(10);
    prices.setSubscription('claude-code', 0, '2026-12-20');
    expect(['2026-11-01', '2026-11-10', '2026-12-19', '2026-12-20'].map((day) => api('shop', silent(day)))).toEqual([1, 0, 0, 1]);
    expect(api('site', silent('2026-11-10'))).toBe(1);
    expect(api('shop', { ...silent('2026-11-10'), billing_hint: 'api' })).toBe(1);
  });
  it('a price from a named day: earlier than it only where there was none', () => {
    prices.setSubscription('codex', 20, '2026-11-15');
    later(9);
    prices.setSubscription('codex', 10, '2026-10-01');
    expect(prices.subscriptions()).toEqual([{ harness: 'codex', history: [{ since: '2026-11-15', value: 20 }, { since: '2026-10-01', value: 10 }] }]);
  });
});

describe('the board on this computer', () => {
  let base: string;
  let store: Store;
  let server: Server;
  let port: number;
  const { sessions, token } = signedIn();
  const path = (...parts: string[]) => join(base, ...parts);
  const logs = () => ({ sources: { claudeProjectsDir: path('claude'), codexSessionsDir: null, opencodeDb: null }, cachePath: path('scan.json') });
  const write = (name: string, l: UsageLedger) => {
    mkdirSync(path('root', name, 'board'), { recursive: true });
    writeFileSync(path('root', name, 'board', 'tasks.json'), JSON.stringify(board(null)));
    writeFileSync(path('root', name, 'board', 'usage.json'), JSON.stringify(l));
  };
  const log = (folder: string, name: string, tokens: number) => {
    const dir = path('claude', folder.replace(/[^A-Za-z0-9]/g, '-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.jsonl`), `${JSON.stringify({ type: 'assistant', cwd: folder, timestamp: '2026-12-05T10:00:00.000Z', message: { id: name, model: 'm', content: [], usage: { input_tokens: tokens, output_tokens: 0 } } })}\n`);
  };
  beforeEach(async () => {
    base = mkdtempSync(join(tmpdir(), 'kanban-spending-'));
    mkdirSync(path('root'));
    writeFileSync(path('prices.json'), JSON.stringify(CONFIG));
    store = new Store(path('root'), new BoardDb(path('board.db')));
    server = createServer(createApiHandler(store, { sessions, economicsConfig: path('prices.json'), usage: logs() }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    await new Promise((r) => server.close(r));
    store.db.close();
    rmSync(base, { recursive: true, force: true });
  });

  it('puts all the projects side by side, and says which of them it could not read', async () => {
    write('shop', ledger(session('K-001', 9, '2026-12-05')));
    write('site', ledger(session(null, 3, '2026-12-05')));
    write('torn', ledger());
    writeFileSync(path('root', 'torn', 'board', 'usage.json'), '{');
    const { status, data } = await http(port, 'GET', '/api/spending');
    expect(status).toBe(200);
    expect(data.spending).toMatchObject({ projects: [{ name: 'shop' }, { name: 'site' }], unread: [{ name: 'torn' }], subscriptions: [], titles: { m: 'Model M' } });
    for (const name of ['shop', 'site']) {
      const own = (await http(port, 'GET', `/api/tenants/${name}/economics`)).data.report.total.api_usd;
      expect(spendingOf(data.spending, { days: null, project: name }).total.usd).toBe(own);
    }
  });
  it('gives the same work with the kinds of its tokens, for a file', async () => {
    write('shop', ledger(session('K-001', 9, '2026-12-05'), session(null, 1, '2026-12-05', 'api', 'codex', 'unknown')));
    write('torn', ledger());
    writeFileSync(path('root', 'torn', 'board', 'usage.json'), '{');
    const { data } = await http(port, 'GET', '/api/spending/work');
    expect(data.work).toMatchObject([
      { project: 'shop', day: '2026-12-05', card: 'K-001', api_usd: 9, tokens: 9e6, kinds: { ...zeroTokens(), input: 9e6 }, price: { output: 1 }, hole: false },
      { project: 'shop', card: null, model: 'unknown', api_usd: 0, tokens: 1e6, price: null, hole: true },
    ]);
    // The page itself is not made heavier by it.
    expect(Object.keys((await http(port, 'GET', '/api/spending')).data.spending.projects[0].days[0])).toEqual(['day', 'card', 'model', 'harness', 'billing', 'api_usd', 'tokens']);
  });
  it('the price of a subscription is written down by the person, into the database', async () => {
    const say = { harness: 'claude-code', month_usd: 100 };
    expect(await http(port, 'PUT', '/api/subscriptions', say)).toMatchObject({ status: 403, data: { error: { code: 'human_only' } } });
    expect(existsSync(path('board.db'))).toBe(false);
    expect((await http(port, 'PUT', '/api/subscriptions', say, asHuman(port, token))).data.spending.subscriptions).toEqual([{ harness: 'claude-code', history: [{ since: '', value: 100 }] }]);
    expect(await http(port, 'PUT', '/api/subscriptions', { ...say, month_usd: 'a lot' }, asHuman(port, token))).toMatchObject({ status: 400, data: { error: { code: 'invalid_subscription' } } });
    expect(store.db.all('SELECT name, month_usd FROM subscriptions')).toEqual([{ name: 'claude-code', month_usd: 100 }]);
    expect(readFileSync(path('prices.json'), 'utf8')).toBe(JSON.stringify(CONFIG));
  });
  it('of the work outside the projects only the number of tokens is kept, and reading again changes nothing', async () => {
    write('shop', ledger());
    log(path('root', 'shop'), 'in', 700);
    log(path('root', 'without-a-board'), 'near', 200);
    log(path('secret-client'), 'far', 100);
    await collectUsage(store, logs());
    const kept = () => store.db.all('SELECT session, day, tokens FROM usage_loose ORDER BY tokens');
    const first = kept();
    expect(first).toMatchObject([{ day: '2026-12-05', tokens: 100 }, { day: '2026-12-05', tokens: 200 }]);
    expect(JSON.stringify(first)).not.toMatch(/secret|without/);
    await collectUsage(store, logs());
    expect(kept()).toEqual(first);
    expect((await http(port, 'GET', '/api/spending')).data.spending.loose).toEqual([{ day: '2026-12-05', harness: 'claude-code', tokens: 300 }]);
    expect(store.readUsage('shop').sessions).toHaveLength(1);

    // The folder has got a board: its work is counted there now, and once.
    write('without-a-board', ledger());
    await collectUsage(store, logs());
    expect(kept()).toMatchObject([{ tokens: 100 }]);
    // The log was cleaned up, the work was done all the same.
    rmSync(path('claude'), { recursive: true });
    await collectUsage(store, logs());
    expect(kept()).toMatchObject([{ tokens: 100 }]);
  });
});
