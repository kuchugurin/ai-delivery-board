// Two agents and one card: who holds it, who is stopped, and when the hold ends.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { Claims, LEASE_MS } from '../server/claims';
import { Store } from '../server/store';
import { asHuman, http, signedIn } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;
let clock: number;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-claims-'));
  mkdirSync(join(root, 'shop'));
  clock = Date.now();
  const auth = signedIn();
  token = auth.token;
  server = createServer(createApiHandler(new Store(root), { sessions: auth.sessions, claims: new Claims(join(root, 'claims.json'), () => clock) }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  for (const title of ['one', 'two']) await tool('create_card', { title, criteria: ['a'] });
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

/** A card is handed over with a word on every criterion. */
const say = async (claim?: string, more: object = {}) =>
  tool('update_card', { card: 'K-001', results: [{ n: 1, got: 'Look at order 12' }], rev: (await tool('get_card', { card: 'K-001' })).rev, ...(claim ? { claim } : {}), ...more });

const META = 'io.modelcontextprotocol/';
/** A call of the connector. `who` is what the client calls itself: two talks of one agent have the same name. */
async function tool(name: string, args: Record<string, unknown> = {}, who = 'claude-code', extra: Record<string, unknown> = {}) {
  const params = { name, arguments: args, _meta: { [`${META}protocolVersion`]: '2026-07-28', [`${META}clientInfo`]: { name: who }, [`${META}clientCapabilities`]: {}, ...extra } };
  const { data } = await http(port, 'POST', '/mcp/shop', { jsonrpc: '2.0', id: 1, method: 'tools/call', params }, { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', 'Mcp-Name': name });
  const text: string = data.result.content[0].text;
  return data.result.isError ? { refused: text } : JSON.parse(text);
}
const T = '/api/tenants/shop';
const human = (method: string, path: string, body?: unknown) => http(port, method, T + path, body, asHuman(port, token));
const script = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => http(port, method, T + path, body, headers);
const held = async () => Object.keys((await script('GET', '/board')).data.claims);
const log = () => readFileSync(join(root, 'shop', 'board', 'activity.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const minutes = (n: number) => {
  clock += n * 60_000;
};

describe('an agent takes a card', () => {
  it('a move to build takes it; another talk of the same agent is stopped in every write, and the log shows it', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    expect(claim).toMatch(/^[0-9a-f]{8}$/);
    for (const [name, args] of [
      ['update_card', { state: 'mine' }],
      ['move_card', { stage: 'verify' }],
      ['trash_card', { reason: 'no' }],
      ['take_card', {}],
      ['leave_card', {}],
    ] as const) {
      expect((await tool(name, { card: 'K-001', ...args })).refused, name).toMatch(/^card_taken: K-001 is taken by claude-code, last active 0 min ago/);
      expect(log().at(-1), name).toMatchObject({ card: 'K-001', refused: 'card_taken' });
    }
    expect((await tool('update_card', { card: 'K-001', state: 'going on', claim })).claim).toBe(claim);
    // The other card is free for everyone.
    expect((await tool('take_card', { card: 'K-002' })).claim).not.toBe(claim);
  });

  it('two agents at the same moment: one gets the card', async () => {
    const answers = await Promise.all(Array.from({ length: 8 }, () => tool('take_card', { card: 'K-001' })));
    expect(answers.filter((a) => a.claim)).toHaveLength(1);
    expect(answers.filter((a) => a.refused?.startsWith('card_taken'))).toHaveLength(7);
  });

  it('the first write to a card that already stands in build takes it too', async () => {
    await human('POST', '/cards/K-001/move', { stage: 'build' });
    expect((await tool('update_card', { card: 'K-002', state: 'an idea' })).claim).toBeUndefined();
    expect((await tool('update_card', { card: 'K-001', state: 'mine' })).claim).toBeTruthy();
    expect((await tool('update_card', { card: 'K-001', state: 'no, mine' })).refused).toMatch(/^card_taken/);
  });

  it('a move to the stage where the card already stands takes it, or is refused like any other write', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    expect((await tool('move_card', { card: 'K-001', stage: 'build' })).refused).toMatch(/^card_taken/);
    expect(await tool('move_card', { card: 'K-001', stage: 'build', claim })).toMatchObject({ already_there: { id: 'K-001' }, claim });
    await human('POST', '/cards/K-002/move', { stage: 'build' });
    expect((await tool('move_card', { card: 'K-002', stage: 'build' })).claim).toBeTruthy();
    expect((await tool('take_card', { card: 'K-002' })).refused).toMatch(/^card_taken/);
  });

  it('the holder is told that the card is its own', async () => {
    const { claim } = await tool('take_card', { card: 'K-001' });
    expect((await tool('get_card', { card: 'K-001', claim })).taken).toEqual({ by: 'you' });
    const turn = { 'x-codex-turn-metadata': { session_id: 'talk-1' } };
    await tool('move_card', { card: 'K-002', stage: 'build' }, 'codex', turn);
    expect((await tool('start', {}, 'codex', turn)).in_work[0].taken).toBe('by you');
    expect((await tool('start', {}, 'codex')).in_work[0].taken).toMatch(/^by codex/);
    // The key used in a second conversation does not lock the first one out.
    const key = (await tool('update_card', { card: 'K-002', state: 'a' }, 'codex', turn)).claim;
    await tool('update_card', { card: 'K-002', state: 'b', claim: key }, 'codex', { 'x-codex-turn-metadata': { session_id: 'talk-2' } });
    expect((await tool('update_card', { card: 'K-002', state: 'c' }, 'codex', turn)).updated.state).toBe('c');
  });

  it('lists and get_card say who holds it and never show the key', async () => {
    const { claim } = await tool('take_card', { card: 'K-001' });
    minutes(5);
    const answers = [await tool('start', {}, 'other'), await tool('list_cards', {}, 'other'), await tool('get_card', { card: 'K-001' }, 'other'), (await script('GET', '/board')).data, (await human('GET', '/activity')).data];
    expect(answers[1].cards[0].taken).toMatch(/^by claude-code, last active \d+ min ago$/);
    expect(answers[2].taken.by).toBe('claude-code');
    expect(JSON.stringify(answers)).not.toContain(claim);
  });

  it('Codex names its conversation, so it needs no key', async () => {
    const turn = (session_id: string) => ({ 'x-codex-turn-metadata': { session_id, model: 'gpt-x' } });
    await tool('move_card', { card: 'K-001', stage: 'build' }, 'codex', turn('talk-1'));
    expect((await tool('update_card', { card: 'K-001', state: 'a' }, 'codex', turn('talk-1'))).updated.state).toBe('a');
    expect((await tool('update_card', { card: 'K-001', state: 'b' }, 'codex', turn('talk-2'))).refused).toMatch(/^card_taken/);
    expect(log().at(-2).agent).toEqual({ name: 'codex', model: 'gpt-x', session: 'talk-1' });
  });
});

describe('the hold ends', () => {
  it('when the card is handed over, returned to the inbox or thrown away, whoever does it', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    await say(claim);
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim });
    expect(await held()).toEqual([]);
    // A reviewer may hold it in verify.
    const review = await tool('take_card', { card: 'K-001' }, 'reviewer');
    expect((await tool('update_card', { card: 'K-001', state: 'x', claim })).refused).toMatch(/^card_taken/);
    expect((await tool('update_card', { card: 'K-001', state: 'x', claim: review.claim })).claim).toBe(review.claim);
    await human('POST', '/cards/K-001/move', { stage: 'inbox', reason: 'Not now' });
    expect(await held()).toEqual([]);
    const again = await tool('take_card', { card: 'K-001' });
    await tool('trash_card', { card: 'K-001', reason: 'no', claim: again.claim });
    expect(await held()).toEqual([]);
  });

  it('two hours after the last write; the first holder goes on if nobody came', async () => {
    const { claim } = await tool('take_card', { card: 'K-001' });
    minutes(LEASE_MS / 60_000 - 1);
    expect((await tool('take_card', { card: 'K-001' })).refused).toMatch(/^card_taken/);
    await tool('update_card', { card: 'K-001', state: 'alive', claim });
    minutes(LEASE_MS / 60_000 - 1);
    expect(await held()).toEqual(['K-001']);
    minutes(2);
    expect(await held()).toEqual([]);
    expect((await tool('update_card', { card: 'K-001', state: 'back', claim })).claim).toBe(claim);
    minutes(LEASE_MS / 60_000 + 1);
    const other = await tool('take_card', { card: 'K-001' });
    expect(other.claim).not.toBe(claim);
    expect((await tool('update_card', { card: 'K-001', state: 'back', claim })).refused).toMatch(/^card_taken/);
  });

  it('by a human on the page; by a stranger, no', async () => {
    await tool('take_card', { card: 'K-001' });
    expect((await script('DELETE', '/cards/K-001/claim')).data.error.code).toBe('card_taken');
    expect((await http(port, 'DELETE', `${T}/cards/K-001/claim`, undefined, { Origin: `http://127.0.0.1:${port}` })).status).toBe(401);
    expect(await held()).toEqual(['K-001']);
    expect((await human('DELETE', '/cards/K-001/claim')).data.claims).toEqual({});
    expect(log().at(-1)).toMatchObject({ actor: 'human', action: 'leave', card: 'K-001' });
  });

  it('taking over needs a reason, which the log and the first agent get', async () => {
    const { claim } = await tool('take_card', { card: 'K-001' });
    expect((await tool('take_card', { card: 'K-001', take_over: ' \u200b ' })).refused).toMatch(/^reason_required/);
    const next = await tool('take_card', { card: 'K-001', take_over: 'The human said so' }, 'codex');
    expect(log().at(-1)).toMatchObject({ action: 'take', fields: ['take_over'] });
    expect((await tool('update_card', { card: 'K-001', state: 'x', claim })).refused).toContain('It took the card over: "The human said so"');
    expect((await tool('leave_card', { card: 'K-001', claim: next.claim })).was_held).toBe(true);
    // Nobody has lost a free card, so the log does not say that it was taken over.
    expect((await tool('take_card', { card: 'K-001', take_over: 'just in case' })).claim).toBeTruthy();
    expect(log().at(-1)).toMatchObject({ action: 'take', fields: [] });
  });

  it('when a human sends the card back from its reviewer, the author can go on', async () => {
    await say();
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [] });
    await tool('take_card', { card: 'K-001' }, 'reviewer');
    await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'A test is missing' });
    expect((await tool('update_card', { card: 'K-001', state: 'fixing' })).claim).toBeTruthy();
  });
});

describe('the others', () => {
  it('a human writes to a held card and does not take it away', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    expect((await human('PATCH', '/cards/K-001', { patch: { next: 'look at this' } })).status).toBe(200);
    expect((await tool('update_card', { card: 'K-001', state: 'ok', claim })).updated.next).toBe('look at this');
  });

  it('a script over HTTP is stopped by a hold, is not locked out by its own move, and can hold a card with a key', async () => {
    await script('POST', '/cards/K-002/move', { stage: 'build' });
    expect((await script('PATCH', '/cards/K-002', { patch: { state: 'on' } })).status).toBe(200);
    expect(await held()).toEqual([]);
    const { data } = await script('POST', '/cards/K-002/claim', {});
    expect((await script('PATCH', '/cards/K-002', { patch: { state: 'x' } })).status).toBe(409);
    expect((await script('PATCH', '/cards/K-002', { patch: { state: 'x' } }, { 'X-Agent-Claim': data.claim })).status).toBe(200);
    expect((await human('POST', '/cards/K-001/claim', {})).data.error.code).toBe('agent_only');
  });

  it('accepted work and a missing card cannot be taken', async () => {
    await human('PATCH', '/cards/K-001', { patch: { criteria: [{ text: 'a', done: true }], stage: 'verify' } });
    await human('POST', '/cards/K-001/move', { stage: 'release' });
    expect((await tool('take_card', { card: 'K-001' })).refused).toMatch(/^card_accepted/);
    expect((await tool('take_card', { card: 'K-099' })).refused).toMatch(/^card_not_found/);
  });

  it('a hold outlives a restart of the board and leaves nothing in the project; a broken cache does not stop work', async () => {
    const { claim } = await tool('take_card', { card: 'K-001' });
    const again = new Claims(join(root, 'claims.json'), () => clock);
    expect(Object.keys(again.held(join(root, 'shop')))).toEqual(['K-001']);
    expect(existsSync(join(root, 'shop', 'board', 'claims.json'))).toBe(false);
    writeFileSync(join(root, 'claims.json'), '{ torn');
    expect((await tool('update_card', { card: 'K-001', state: 'x', claim })).claim).toBe(claim);
  });

  it.each<[string, (dir: string) => unknown]>([
    ['a null', (dir) => ({ [dir]: { 'K-002': null } })],
    ['no time', (dir) => ({ [dir]: { 'K-002': { key: 'a', by: null, conversation: null, reason: null, last: 1 } } })],
    ['a time that is no time', (dir) => ({ [dir]: { 'K-002': { key: 'a', by: null, conversation: null, reason: null, since: 1, last: 1e20 } } })],
    ['a text for a project', (dir) => ({ [dir]: 'x' })],
    ['a list', () => []],
  ])('%s in the cache is dropped: the board, a human and an agent go on', async (_what, bad) => {
    writeFileSync(join(root, 'claims.json'), JSON.stringify(bad(realpathSync.native(join(root, 'shop')))));
    expect((await script('GET', '/board')).data.claims).toEqual({});
    expect((await human('PATCH', '/cards/K-002', { patch: { next: 'x' } })).status).toBe(200);
    expect((await tool('take_card', { card: 'K-002' })).claim).toBeTruthy();
    expect(await held()).toEqual(['K-002']);
  });

  it('a cache that cannot be written: one card still goes to one agent', async () => {
    rmSync(join(root, 'claims.json'), { force: true });
    mkdirSync(join(root, 'claims.json')); // a folder in its place: nobody can replace it, root included
    writeFileSync(join(root, 'claims.json', 'x'), '');
    expect((await tool('take_card', { card: 'K-001' })).claim).toBeTruthy();
    expect((await tool('take_card', { card: 'K-001' })).refused).toMatch(/^card_taken/);
    expect(await held()).toEqual(['K-001']);
  });

  it('one project under two names is one board', async (test) => {
    try {
      symlinkSync(join(root, 'shop'), join(root, 'same-shop'), 'junction');
    } catch {
      return test.skip();
    }
    await tool('take_card', { card: 'K-001' });
    expect((await http(port, 'POST', '/api/tenants/same-shop/cards/K-001/claim', {})).data.error.code).toBe('card_taken');
  });
});

describe('a criterion for another agent', () => {
  const FOR_ANOTHER = 'This criterion is for another agent or a person to check, not whoever did the work: "a".';
  const check = async (who: string) => tool('update_card', { card: 'K-001', check: [1], results: [{ n: 1, got: '40 of 40' }], rev: (await tool('get_card', { card: 'K-001' })).rev }, who);

  it('the author does not check it under any version of its name; another agent does, without taking the card', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' }, 'claude-code 2.1');
    const { rev } = await tool('get_card', { card: 'K-001' });
    await tool('update_card', { card: 'K-001', needs_other_agent: [1], results: [{ n: 1, got: 'Look at order 12' }], rev, claim }, 'claude-code 2.1');
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim }, 'claude-code 2.1');
    for (const who of ['claude-code 2.1', 'claude-code 2.2', 'Claude Code']) expect((await check(who)).refused).toBe(`other_agent_required: ${FOR_ANOTHER}`);
    expect((await check('codex-mcp-client 0.9')).updated.id).toBe('K-001');
    expect((await tool('get_card', { card: 'K-001' })).criteria).toEqual([{ n: 1, text: 'a', done: true, result: '40 of 40', check_by: 'other_agent', checked_by: 'codex-mcp-client 0.9' }]);
    expect(await held()).toEqual([]);
  });

  it('Hermes is one agent, by the name of its program and by the name from its settings', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' }, 'hermes-agent 0.23.0');
    await tool('update_card', { card: 'K-001', needs_other_agent: [1], results: [{ n: 1, got: 'Look at order 12' }], rev: (await tool('get_card', { card: 'K-001' })).rev, claim }, 'hermes-agent 0.23.0');
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim }, 'hermes-agent 0.23.0');
    expect((await check('Hermes')).refused).toMatch(/^other_agent_required/);
    expect((await check('Claude Code')).updated.id).toBe('K-001');
  });

  it('a check that fails sends the card back, and that does not make the checker an author', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    await tool('update_card', { card: 'K-001', needs_other_agent: [1], results: [{ n: 1, got: 'Look at order 12' }], rev: (await tool('get_card', { card: 'K-001' })).rev, claim });
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim });
    const { rev } = await tool('get_card', { card: 'K-001' });
    await tool('update_card', { card: 'K-001', fail: [1], results: [{ n: 1, got: '38 of 40' }], rev }, 'codex');
    expect((await tool('list_cards', { query: 'one' })).cards[0].criteria).toBe('0/1 done, 1 failed');
    await human('POST', '/cards/K-001/move', { stage: 'build', before_id: null, reason: 'Emails came for 38 payments of 40' });
    const again = await tool('take_card', { card: 'K-001' });
    // Another agent says whether it holds now; the author says what it has done about it.
    expect((await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim: again.claim })).refused).toMatch(/^criteria_unanswered/);
    await say(again.claim, { uncheck: [1], results: [{ n: 1, got: 'Two emails were lost in the queue, fixed' }] });
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim: again.claim });
    expect((await check('claude-code')).refused).toMatch(/^other_agent_required/);
    expect((await check('codex')).updated.id).toBe('K-001');
  });

  it('nobody is another agent when the work left no author', async () => {
    await human('POST', '/cards/K-001/move', { stage: 'verify', before_id: null });
    await human('PATCH', '/cards/K-001', { patch: { criteria: [{ text: 'a', done: false, check_by: 'other_agent' }] } });
    expect((await check('codex')).refused).toBe(`other_agent_required: ${FOR_ANOTHER} The board does not know who did the work: leave it to a person.`);
  });

  it('nor is one that does not say its name, and it is told how to say it', async () => {
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    await tool('update_card', { card: 'K-001', needs_other_agent: [1], results: [{ n: 1, got: 'Look at order 12' }], rev: (await tool('get_card', { card: 'K-001' })).rev, claim });
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim });
    const mark = { patch: { criteria: [{ text: 'a', done: true, result: '40 of 40' }] } };
    expect((await script('PATCH', '/cards/K-001', mark)).data.error).toMatchObject({ code: 'other_agent_required', message: `${FOR_ANOTHER} The board does not know who you are: give your name in the X-Agent-Name header.` });
    expect((await script('PATCH', '/cards/K-001', mark, { 'X-Agent-Name': 'night-check' })).data.board.cards.find((c: { id: string }) => c.id === 'K-001').criteria[0]).toMatchObject({ done: true, checked_by: 'night-check' });
  });
});
