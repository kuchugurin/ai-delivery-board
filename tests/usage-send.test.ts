// What goes from this computer to a board on a server: the work on its cards, in numbers, and nothing about anything else.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attribute, connectorName, touchOfTool } from '../server/usage/attribute';
import { markOf } from '../server/usage/mark';
import { MARK, cronWith } from '../server/usage/schedule';
import { SendProblem, gather, movedOf, send, serverOf } from '../server/usage/send';
import type { SentSession } from '../server/usage/send';

let place: string;
beforeEach(() => void (place = mkdtempSync(join(tmpdir(), 'send-'))));
afterEach(() => rmSync(place, { recursive: true, force: true }));

type Said = [at: string, id: string, tool?: string, card?: string, command?: string];
/** A log of Claude Code: every line is an answer of 10 tokens in and 5 out, some of them call a tool. */
function log(session: string, folder: string, said: Said[]): void {
  const cwd = join(place, folder);
  mkdirSync(cwd, { recursive: true });
  mkdirSync(join(place, 'claude', folder.replace(/\W/g, '-')), { recursive: true });
  const lines = said.map(([at, id, name, card, command]) => ({
    type: 'assistant', cwd, timestamp: `2026-12-24T${at}:00.000Z`,
    message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 }, content: name ? [{ type: 'tool_use', name, input: command ? { command } : { card } }] : [] },
  }));
  writeFileSync(join(place, 'claude', folder.replace(/\W/g, '-'), `${session}.jsonl`), lines.map((x) => JSON.stringify(x)).join('\n'));
}
const collected = (projects: string[], moved: Record<string, string> = {}, cachePath: string | null = null, marks: Record<string, string[]> = {}) =>
  gather({ sources: { claudeProjectsDir: join(place, 'claude'), codexSessionsDir: null, opencodeDb: null }, cachePath, projects, moved, marks });
const rows = (sessions: readonly SentSession[]) => sessions.flatMap((s) => s.hours.map((h) => `${h.project} ${h.hour.slice(11, 13)}h ${h.card ?? '-'} ${h.messages}`)).sort();

describe('a card on a server', () => {
  it('is known by the name of the connector, whatever agent writes the log', () => {
    expect(touchOfTool('mcp__onmyok-shop__update_card', { card: 'K-001' })).toEqual({ tenant: 'shop', card: 'K-001', server: true });
    expect(touchOfTool('onmyok-my-shop_move_card', '{"card":"K-002"}')).toEqual({ tenant: 'my-shop', card: 'K-002', server: true });
    expect(touchOfTool('mcp__onmyok-shop__get_card', { card: 'K-001' })).toBeNull(); // reading is not work
    expect(touchOfTool('mcp__kanban-shop__update_card', { card: 'K-001' })).toEqual({ tenant: 'shop', card: 'K-001' });
    expect(connectorName('My Shop!')).toBe('my-shop');
  });

  it('is not a card of the local board with the same number', () => {
    const at = '2026-12-24T10:00:00.000Z';
    const tokens = { input: 1, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0, output: 0 };
    const trace = { harness: 'codex' as const, session: 's', cwd: '', started_at: at, ended_at: at, billing_hint: null, events: [{ at, kind: 'usage' as const, model: 'm', tokens, cost_usd: null }, { at, kind: 'touch' as const, tenant: 'shop', card: 'K-001', server: true as const }] };
    expect(attribute(trace, 'shop', new Set(['shop']))).toMatchObject([{ tenant: 'shop', card: null }]);
  });
});

describe('what is collected for a server', () => {
  it('is the work on its cards by the hour, and work without a card in the same folder', async () => {
    log('a', 'shop', [['10:05', '1'], ['10:59', '2', 'mcp__onmyok-shop__take_card', 'K-001'], ['11:01', '3', 'mcp__onmyok-shop__update_card', 'K-001'], ['11:30', '4', 'mcp__onmyok-shop__update_card', 'K-002']]);
    log('b', 'shop', [['12:00', '5']]);
    log('c', 'diary', [['12:00', '6']]);
    log('d', 'other', [['12:00', '7', 'mcp__onmyok-other__update_card', 'K-001']]); // a project this computer may not send to
    const { sessions } = await collected(['shop']);
    expect(rows(sessions)).toEqual(['shop 10h K-001 2', 'shop 11h K-001 1', 'shop 11h K-002 1', 'shop 12h - 1']);
    expect(sessions.find((s) => s.hours.length === 3)?.hours[0].tokens).toEqual([20, 0, 0, 0, 10]);
  });

  it('is one number a day of all the other work, and nothing else about it', async () => {
    log('a', 'shop', [['10:00', '1', 'mcp__onmyok-shop__update_card', 'K-001']]);
    log('c', 'diary', [['09:00', '6'], ['12:00', '7']]);
    const other = (await collected(['shop'])).sessions.filter((s) => s.hours.length === 0);
    expect(other).toEqual([{ key: expect.stringMatching(/^claude-code:[0-9a-f]{32}$/), harness: 'claude-code', paid: null, hours: [], unplaced: [{ day: '2026-12-24', tokens: 30 }] }]);
    // When its project appears, the same session is sent with it, and the number is there no more.
    log('c', 'diary', [['09:00', '6'], ['12:00', '7', 'mcp__onmyok-diary__update_card', 'K-001']]);
    const again = (await collected(['shop', 'diary'])).sessions.find((s) => s.key === other[0].key);
    expect([again?.hours.length, again?.unplaced]).toEqual([2, []]);
  });

  it('says nothing about folders, files and sessions', async () => {
    log('my-session-id', 'shop', [['10:05', '1', 'mcp__onmyok-shop__update_card', 'K-001', undefined]]);
    const text = JSON.stringify((await collected(['shop'])).sessions);
    log('c', 'secret diary', [['12:00', '6']]);
    expect(JSON.stringify((await collected(['shop'])).sessions)).not.toMatch(/secret|diary/);
    expect(text).not.toMatch(/my-session-id|jsonl|cwd/);
    expect(text).not.toContain(JSON.stringify(place).slice(1, -1));
  });

  it('tells the person at the computer, and nobody else, in which folders the other work was done', async () => {
    log('a', 'shop', [['10:00', '1', 'mcp__onmyok-shop__update_card', 'K-001'], ['10:30', '2']]);
    log('b', 'diary/notes', [['09:00', '3']]);
    log('c', 'diary/drafts', [['12:00', '4'], ['13:00', '5']]);
    log('d', 'letters', [['12:00', '6']]);
    mkdirSync(join(place, 'diary', '.git'), { recursive: true });
    const { outside, sessions } = await collected(['shop']);
    expect(outside).toEqual([
      { folder: join(place, 'diary'), harnesses: ['claude-code'], sessions: 2, tokens: 45, last: '2026-12-24' },
      { folder: join(place, 'letters'), harnesses: ['claude-code'], sessions: 1, tokens: 15, last: '2026-12-24' },
    ]);
    expect(JSON.stringify(sessions)).not.toMatch(/diary|letters|notes/);
  });

  it('covers what lies inside a repository, and only the very folder when it is not one', async () => {
    log('a', 'shop', [['10:00', '1', 'mcp__onmyok-shop__update_card', 'K-001']]);
    log('b', join('shop', 'web'), [['11:00', '2']]);
    expect(rows((await collected(['shop'])).sessions)).toEqual(['shop 10h K-001 1']);
    mkdirSync(join(place, 'shop', '.git'));
    expect(rows((await collected(['shop'])).sessions)).toEqual(['shop 10h K-001 1', 'shop 11h - 1']);
  });

  it('is nothing when two projects have one name for agents', async () => {
    log('a', 'shop', [['10:00', '1', 'mcp__onmyok-my-shop__update_card', 'K-001']]);
    expect(await collected(['My Shop', 'my-shop'])).toMatchObject({ unclear: ['my-shop'] });
    expect(rows((await collected(['My Shop', 'my-shop'])).sessions)).toEqual([]);
    expect(rows((await collected(['My Shop'])).sessions)).toEqual(['My Shop 10h K-001 1']);
  });

  it('is the same from the cache', async () => {
    log('a', 'shop', [['10:00', '1', 'mcp__onmyok-shop__update_card', 'K-001'], ['11:00', '2']]);
    const cache = join(place, 'cache.json');
    const first = await collected(['shop'], {}, cache);
    const second = await collected(['shop'], {}, cache);
    expect([first.reports[0].read, second.reports[0].read]).toEqual([1, 0]);
    expect(second.sessions).toEqual(first.sessions);
  });
});

describe('a local board that has moved', () => {
  const ledger = (folder: string) => {
    mkdirSync(join(place, folder, 'board'), { recursive: true });
    const tokens = { input: 7, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0, output: 0 };
    const session = (key: string, card: string) => ({ key, harness: 'claude-code', session: key, folder, started_at: '2026-11-01T09:10:00.000Z', ended_at: '2026-11-01T09:40:00.000Z', billing_hint: null, parts: [{ card, model: 'claude-opus-5-5', messages: 3, tokens, cost_usd: null }] });
    writeFileSync(join(place, folder, 'board', 'usage.json'), JSON.stringify({ schema: 1, updated_at: '', sessions: [session('claude-code:gone', 'K-007'), session('claude-code:a', 'K-008')] }));
  };

  it('takes its spend along, also what only its ledger remembers, and nothing when it has not moved', async () => {
    ledger('shop');
    log('a', 'shop', [['10:00', '1', 'mcp__kanban__update_card', 'K-001'], ['10:10', '2', 'Bash', undefined, 'curl http://127.0.0.1:7771/api/tenants/shop/cards/K-002/move']]);
    log('b', 'blog', [['12:00', '3', 'mcp__kanban__update_card', 'K-001']]);
    expect(rows((await collected(['shop'])).sessions)).toEqual([]);
    const moved = { [join(place, 'shop')]: 'shop' };
    // The session "a" has its log, so the ledger is not asked about it.
    expect(rows((await collected(['shop'], moved)).sessions)).toEqual(['shop 09h K-007 3', 'shop 10h K-001 1', 'shop 10h K-002 1']);
    expect(rows((await collected([], moved)).sessions)).toEqual([]);
  });

  const MADE = '2026-11-01T09:00:00+05:00';
  const board = (folder: string, cards: [id: string, at: string][] = [['K-001', MADE]]) => {
    mkdirSync(join(place, folder, 'board'), { recursive: true });
    writeFileSync(join(place, folder, 'board', 'tasks.json'), JSON.stringify({ cards: [], archive: cards.map(([id, created_at]) => ({ id, created_at })), trash: [] }));
  };
  const curl = (name: string, card: string) => `curl http://127.0.0.1:7771/api/tenants/${name}/cards/${card}/move`;

  it('is known by its cards, whatever it is called there, and nobody has to say so', async () => {
    board('shop');
    board('blog', [['K-001', '2026-11-01T09:00:01+05:00']]);
    log('a', 'shop', [['10:00', '1', 'mcp__kanban__update_card', 'K-001']]);
    log('b', 'blog', [['12:00', '2', 'mcp__kanban__update_card', 'K-001']]);
    log('c', '.', [['13:00', '3', 'Bash', undefined, curl('shop', 'K-002')]]); // from the folder of all the projects
    // The server tells the same moment by another clock.
    const marks = { store: [markOf('K-001', '2026-11-01T04:00:00.000Z'), markOf('K-900', '2026-12-20T00:00:00Z')], blog: [markOf('K-001', '2026-10-01T00:00:00Z')] };
    const got = await collected(['blog', 'store'], {}, null, marks);
    expect(rows(got.sessions)).toEqual(['store 10h K-001 1', 'store 13h K-002 1']);
    expect(got.brought).toEqual([{ folder: join(place, 'shop'), project: 'store' }]);
    expect((await collected(['blog'], {}, null, marks)).brought).toEqual([]); // no right to that project
    expect(rows((await collected(['blog', 'store'])).sessions)).toEqual([]); // a server from before names no marks
    expect((await collected(['blog', 'store'], { [join(place, 'shop')]: 'blog' }, null, marks)).brought).toEqual([{ folder: join(place, 'shop'), project: 'blog' }]); // what is said by hand is stronger
  });

  it('does not take the cards of boards that were only tried out in its folder', async () => {
    board('shop');
    mkdirSync(join(place, 'blog'));
    log('a', 'shop', [['10:00', '1', 'Bash', undefined, curl('demo', 'K-003')], ['11:00', '2', 'mcp__kanban__update_card', 'K-001'], ['12:00', '3', 'Bash', undefined, curl('$T', 'K-002')], ['13:00', '4', 'Bash', undefined, curl('blog', 'K-004')]]);
    log('b', 'shop', [['14:00', '5', 'Bash', undefined, curl('demo', 'K-003')]]);
    const { sessions } = await collected(['shop'], {}, null, { shop: [markOf('K-001', MADE)] });
    // The work of ten o'clock went on to K-001, and a session with nothing else is work without a card. `blog` is a real neighbour: its own.
    expect(rows(sessions)).toEqual(['shop 10h K-001 1', 'shop 11h K-001 1', 'shop 12h K-002 1', 'shop 14h - 1']);
    expect(sessions.flatMap((s) => s.unplaced.map((u) => u.tokens))).toEqual([15]);
  });

  it('is found by the name of its folder or by the one that is given', () => {
    ledger('My shop');
    const folder = join(place, 'My shop');
    expect(movedOf(folder, ['my-shop'])).toEqual([folder, 'my-shop']);
    expect(movedOf(`${folder}=store`, ['store'])).toEqual([folder, 'store']);
    expect(() => movedOf(folder, ['store'])).toThrow(SendProblem);
    expect(() => movedOf(place, ['store'])).toThrow(/no local board/);
  });
});

describe('the way to the server', () => {
  it('is HTTPS, or within this computer', () => {
    expect([serverOf('board.example.com'), serverOf('https://board.example.com/o/one'), serverOf('http://localhost:7790')]).toEqual(['https://board.example.com', 'https://board.example.com', 'http://localhost:7790']);
    for (const bad of ['http://board.example.com', 'ftp://board.example.com', 'https://']) expect(() => serverOf(bad), bad).toThrow(SendProblem);
  });

  it('loses nothing when there is no connection', async () => {
    log('a', 'shop', [['10:00', '1', 'mcp__onmyok-shop__update_card', 'K-001']]);
    const { sessions } = await collected(['shop']);
    const file = join(place, 'sent.json');
    const link = { server: 'http://127.0.0.1:9', organisation: '', key: 'k', moved: {} };
    await expect(send(link, sessions, file, (path, x) => writeFileSync(path, JSON.stringify(x)))).rejects.toThrow(SendProblem);
    expect(existsSync(file)).toBe(false);
  });
});

describe('once an hour', () => {
  it('is one line of cron among those of other programs', () => {
    const others = '0 5 * * * backup\n# a note\n';
    const with1 = cronWith(others, '"node" "/opt/a%b/cli.mjs" costs', 17);
    expect(with1).toBe(`${others}17 * * * * "node" "/opt/a\\%b/cli.mjs" costs ${MARK}\n`);
    expect(cronWith(with1, 'x', 3)).toBe(`${others}3 * * * * x ${MARK}\n`);
    expect(cronWith(with1, null, 0)).toBe(others);
    expect(cronWith(`1 * * * * x ${MARK}\n`, null, 0)).toBe('');
  });
});
