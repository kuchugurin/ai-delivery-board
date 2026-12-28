// Pinned requirements over real HTTP: what an agent hears of them through the connector, what the log keeps, and who may change them.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
import { asHuman, http, signedIn } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-requirements-'));
  mkdirSync(join(root, 'shop'));
  const auth = signedIn();
  token = auth.token;
  server = createServer(createApiHandler(new Store(root), { projectList: join(root, 'projects.json'), sessions: auth.sessions }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

const VERSION = '2026-07-28';
const META = 'io.modelcontextprotocol/';
async function tool(name: string, args: Record<string, unknown> = {}, who = 'codex') {
  const params = { name, arguments: args, _meta: { [`${META}protocolVersion`]: VERSION, [`${META}clientInfo`]: { name: who, version: '1.0' }, [`${META}clientCapabilities`]: {} } };
  const { data } = await http(port, 'POST', '/mcp/shop', { jsonrpc: '2.0', id: 1, method: 'tools/call', params }, { 'MCP-Protocol-Version': VERSION, 'Mcp-Method': 'tools/call', 'Mcp-Name': name });
  const text: string = data.result.content[0].text;
  return data.result.isError ? { refused: text } : JSON.parse(text);
}
const human = (method: string, path: string, body?: unknown) => http(port, method, `/api/tenants/shop${path}`, body, asHuman(port, token));
const board = () => JSON.parse(readFileSync(join(root, 'shop', 'board', 'tasks.json'), 'utf8'));
const log = () => readFileSync(join(root, 'shop', 'board', 'activity.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const rev = async (card: string) => (await tool('get_card', { card })).rev;
const accept = (id: string) => human('POST', `/cards/${id}/move`, { stage: 'release', before_id: null });

/** K-001 is accepted with its first criterion pinned, and K-002 is new in the same section. */
async function pinned() {
  await tool('create_card', { title: 'Guest checkout', section: 'Orders', criteria: ['An order goes through', 'It is fast'] });
  const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
  await tool('update_card', { card: 'K-001', claim, rev: await rev('K-001'), check: [1, 2], results: [{ n: 1, got: '20 of 20' }, { n: 2, got: '0.2 s' }], tests: [{ n: 1, test: 'guest-order' }] });
  await tool('move_card', { card: 'K-001', stage: 'verify', claim, own_decisions: [] });
  await human('PATCH', '/cards/K-001', { patch: { criteria: [{ text: 'An order goes through', done: true, pin: true }, { text: 'It is fast', done: true }] } });
  expect((await accept('K-001')).status).toBe(200);
  await tool('create_card', { title: 'Promo codes', section: 'Orders', criteria: ['Codes work'] });
}

describe('an agent', () => {
  it('hears nothing of requirements where nothing is pinned', async () => {
    await tool('create_card', { title: 'x', section: 'Orders', criteria: ['a'] });
    expect(JSON.stringify([await tool('start'), await tool('get_card', { card: 'K-001' }), await tool('take_card', { card: 'K-001' })])).not.toMatch(/must_hold|pinned/);
  });

  it('gets them with the card, answers them, and does not hand the work over before', async () => {
    await pinned();
    expect((await tool('get_card', { card: 'K-001' })).criteria[0]).toMatchObject({ result: '20 of 20', test: 'guest-order' });
    expect((await tool('start')).how_to_work.at(-1)).toContain('must_hold');
    const asked = [{ id: 'R-1', text: 'An order goes through', shown: 'K-001, by test guest-order' }];
    const { must_hold, claim } = await tool('take_card', { card: 'K-002' });
    expect(must_hold).toEqual(asked);
    expect((await tool('move_card', { card: 'K-002', stage: 'build', claim })).must_hold).toEqual(asked);
    await tool('update_card', { card: 'K-002', claim, rev: await rev('K-002'), check: [1], results: [{ n: 1, got: '3 of 3' }] });
    expect((await tool('move_card', { card: 'K-002', stage: 'verify', claim, own_decisions: [] })).refused).toMatch(/^requirements_unanswered: .*R-1 "An order goes through"/);
    const said = await tool('update_card', { card: 'K-002', claim, rev: await rev('K-002'), requirements: [{ id: 'R-1', state: 'holds', got: '21 of 21', test: 'guest-order' }] });
    expect(said.refused).toBeUndefined();
    expect((await tool('get_card', { card: 'K-002' })).must_hold).toEqual([{ ...asked[0], answer: 'holds: 21 of 21, by test guest-order' }]);
    expect((await tool('move_card', { card: 'K-002', stage: 'verify', claim, own_decisions: [] })).moved.stage).toBe('verify');
    await accept('K-002');
    const accepted = await tool('get_card', { card: 'K-002' });
    expect([accepted.must_hold, accepted.requirements]).toEqual([undefined, [{ id: 'R-1', text: 'An order goes through', answer: 'holds: 21 of 21, by test guest-order' }]]);
    expect(log().filter((e) => e.card === 'K-002').map((e) => [e.action, e.fields, e.refused])).toEqual([
      ['create', expect.any(Array), null],
      ['take', [], null],
      ['move', [], null],
      ['update', ['criteria'], null],
      ['move', [], 'requirements_unanswered'],
      ['update', ['requirements'], null],
      ['move', [], null],
      ['move', [], null],
    ]);
  });

  it('that has not done the work is told apart from its author when the work is accepted', async () => {
    await pinned();
    const { claim } = await tool('move_card', { card: 'K-002', stage: 'build' });
    await tool('update_card', { card: 'K-002', claim, rev: await rev('K-002'), check: [1], results: [{ n: 1, got: '3 of 3' }], requirements: [{ id: 'R-1', state: 'holds', got: 'Seen', test: '' }] });
    await tool('move_card', { card: 'K-002', stage: 'verify', claim, own_decisions: [] });
    await tool('update_card', { card: 'K-002', rev: await rev('K-002'), requirements: [{ id: 'R-1', state: 'holds', got: 'Went through it', test: '' }] }, 'reviewer');
    await accept('K-002');
    expect(board().cards.find((c: { id: string }) => c.id === 'K-002').requirements).toEqual([{ id: 'R-1', text: 'An order goes through', state: 'holds', result: 'Went through it', checked_by: 'reviewer 1.0', other: true }]);
    expect(board().requirements.list[0].proof.other).toBeUndefined();
  });

  it('answers for the words it has read: when a human has changed them meanwhile, it reads them first', async () => {
    await pinned();
    const { claim } = await tool('move_card', { card: 'K-002', stage: 'build' });
    const read = await rev('K-002');
    await human('POST', '/requirements/R-1', { do: 'change', text: 'An order of up to 50 goods goes through', reason: 'Large ones go by phone' });
    const answer = (more: object) => tool('update_card', { card: 'K-002', claim, requirements: [{ id: 'R-1', state: 'holds', got: '20 of 20', test: 'guest-order' }], ...more });
    for (const more of [{}, { rev: read }]) expect((await answer(more)).refused).toMatch(/^stale_card/);
    expect((await answer({ rev: await rev('K-002') })).refused).toBeUndefined();
    // By the address of the page the words themselves are sent.
    const patch = (text: string) => http(port, 'PATCH', '/api/tenants/shop/cards/K-002', { patch: { requirements: [{ id: 'R-1', state: 'holds', result: '20 of 20', text }] } }, { 'X-Agent-Name': 'test-agent 1.0', 'X-Agent-Claim': claim });
    const late = await patch('An order goes through');
    expect([late.status, late.data.error.code, late.data.error.message]).toEqual([409, 'requirement_changed', expect.stringContaining('"An order of up to 50 goods goes through"')]);
  });

  it('changes no requirement, and the refusal stays in the log', async () => {
    await pinned();
    const { status, data } = await http(port, 'POST', '/api/tenants/shop/requirements/R-1', { do: 'drop', reason: 'In the way' }, { 'X-Agent-Name': 'Codex' });
    expect([status, data.error.code]).toEqual([403, 'human_only']);
    expect(log().at(-1)).toMatchObject({ action: 'requirement_drop', requirement: 'R-1', card: null, actor: 'agent', refused: 'human_only' });
  });
});

describe('a human', () => {
  it('lets the work through by changing what the business does not want any more', async () => {
    await pinned();
    const { claim } = await tool('move_card', { card: 'K-002', stage: 'build' });
    await tool('update_card', { card: 'K-002', claim, rev: await rev('K-002'), check: [1], results: [{ n: 1, got: '3 of 3' }], requirements: [{ id: 'R-1', state: 'broken', got: '18 of 20', test: 'guest-order' }] });
    await tool('move_card', { card: 'K-002', stage: 'verify', claim, own_decisions: [] });
    const held = await accept('K-002');
    expect([held.status, held.data.error.code]).toEqual([422, 'requirement_broken']);
    const words = 'An order of up to 50 goods goes through';
    const turned = await human('POST', '/requirements/R-1', { do: 'change', was: 'An order goes through', text: words, reason: 'Large ones go by phone', card: 'K-002' });
    expect([turned.status, turned.data.board.requirements.list[0].text]).toEqual([200, words]);
    expect(log().at(-1)).toMatchObject({ action: 'requirement_change', requirement: 'R-1', card: null, actor: 'human', refused: null });
    expect(JSON.stringify(log())).not.toContain('by phone');
    const late = await human('POST', '/requirements/R-1', { do: 'drop', was: 'An order goes through', reason: 'x1' });
    expect([late.status, late.data.error.code]).toEqual([409, 'requirement_changed']);
    // What is said of the former words is no answer to the new ones.
    expect((await tool('get_card', { card: 'K-002' })).must_hold).toEqual([{ id: 'R-1', text: words, shown: 'not checked since the human changed it' }]);
    expect((await accept('K-002')).status).toBe(200);
  });

  it('gets a plain answer to a number that is not there', async () => {
    await pinned();
    for (const id of ['R-9', 'x']) expect((await human('POST', `/requirements/${id}`, { do: 'drop', reason: 'x1' })).status).toBe(404);
  });
});
