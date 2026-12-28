// The connector for agents: both generations of the protocol, the doors that must stay shut, and the tools.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
import { REPORT, asHuman, http, signedIn } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-mcp-'));
  for (const name of ['shop', 'billing']) mkdirSync(join(root, name));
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

const MODERN = '2026-07-28';
const META = 'io.modelcontextprotocol/';
let n = 0;

/** A request of the current generation: version and client in the body, repeated in the headers. */
function modern(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}, project = 'shop') {
  const body = {
    jsonrpc: '2.0',
    id: ++n,
    method,
    params: { ...params, _meta: { [`${META}protocolVersion`]: MODERN, [`${META}clientInfo`]: { name: 'test-agent', version: '1.0' }, [`${META}clientCapabilities`]: {} } },
  };
  const name: Record<string, string> = method === 'tools/call' ? { 'Mcp-Name': String(params.name) } : {};
  return http(port, 'POST', `/mcp/${project}`, body, { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': method, ...name, ...headers });
}

const legacy = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) => http(port, 'POST', '/mcp/shop', { jsonrpc: '2.0', id: ++n, method, params }, headers);

/** Call a tool; the answer is parsed, a refusal comes back as its text. */
async function tool(name: string, args: Record<string, unknown> = {}, project = 'shop') {
  const { status, data } = await modern('tools/call', { name, arguments: args }, {}, project);
  expect(status).toBe(200);
  const text: string = data.result.content[0].text;
  return data.result.isError ? { refused: text } : JSON.parse(text);
}

const human = (method: string, path: string, body?: unknown) => http(port, method, `/api/tenants/shop${path}`, body, asHuman(port, token));
const board = () => JSON.parse(readFileSync(join(root, 'shop', 'board', 'tasks.json'), 'utf8'));
const log = () => readFileSync(join(root, 'shop', 'board', 'activity.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

describe('the protocol, 2026-07-28', () => {
  it('discover names the version, the server and how to begin', async () => {
    const { status, data } = await modern('server/discover');
    expect(status).toBe(200);
    expect(data.result).toMatchObject({ resultType: 'complete', supportedVersions: [MODERN], capabilities: { tools: {} } });
    expect(data.result.ttlMs).toBeGreaterThanOrEqual(0);
    expect(data.result.instructions).toContain('start');
    expect(data.result._meta[`${META}serverInfo`].name).toBe('kanban');
  });

  it('an unknown version is refused with the versions that work', async () => {
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { [`${META}protocolVersion`]: '1900-01-01' } } };
    const { status, data } = await http(port, 'POST', '/mcp/shop', body, { 'MCP-Protocol-Version': '1900-01-01' });
    expect(status).toBe(400);
    expect(data.error).toMatchObject({ code: -32022, data: { requested: '1900-01-01' } });
    expect(data.error.data.supported).toContain(MODERN);
  });

  it.each([
    ['the method', { 'Mcp-Method': 'tools/list' }],
    ['the tool', { 'Mcp-Name': 'start' }],
    ['the version', { 'MCP-Protocol-Version': '2025-11-25' }],
  ])('a header that says another %s than the body is refused', async (_what, headers) => {
    const { status, data } = await modern('tools/call', { name: 'trash_card', arguments: {} }, headers);
    expect(status).toBe(400);
    expect(data.error.code).toBe(-32020);
  });

  it('a name in Base64 is decoded before the comparison', async () => {
    const { status } = await modern('tools/call', { name: 'start' }, { 'Mcp-Name': `=?base64?${Buffer.from('start').toString('base64')}?=` });
    expect(status).toBe(200);
  });

  it('an unknown method is 404, an unknown tool is an error of the call', async () => {
    const missing = await modern('resources/list');
    expect([missing.status, missing.data.error.code]).toEqual([404, -32601]);
    expect((await modern('tools/call', { name: 'push' })).data.error.code).toBe(-32602);
  });
});

describe('the protocol, 2025-11-25 and before', () => {
  it('initialize, then calls; the name given at the start reaches the log', async () => {
    const hello = await legacy('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old-agent', version: '2.0' } });
    expect(hello.data.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'kanban' }, capabilities: { tools: {} } });
    const session = String(hello.headers['mcp-session-id']);
    expect(session).toMatch(/^[\x21-\x7e]+$/);
    const headers = { 'MCP-Protocol-Version': '2025-06-18', 'Mcp-Session-Id': session };
    expect((await legacy('tools/list', {}, headers)).data.result.tools.length).toBeGreaterThan(5);
    await legacy('tools/call', { name: 'create_card', arguments: { title: 'x' } }, headers);
    expect(log()[0].agent).toMatchObject({ name: 'old-agent 2.0', session: session.split('.')[0] });
  });

  it('an unknown version is answered with the latest of the generation', async () => {
    expect((await legacy('initialize', { protocolVersion: '2024-11-05', capabilities: {} })).data.result.protocolVersion).toBe('2025-11-25');
  });

  it('ping is answered; an unknown method is an error with status 200', async () => {
    expect((await legacy('ping')).data.result).toEqual({});
    const { status, data } = await legacy('prompts/list');
    expect([status, data.error.code]).toEqual([200, -32601]);
  });
});

describe('the doors that stay shut', () => {
  it('a page in a browser is refused, also the board page of a signed-in human', async () => {
    for (const headers of [{ Origin: 'https://evil.example' }, asHuman(port, token)]) {
      expect((await modern('tools/call', { name: 'create_card', arguments: { title: 'x' } }, headers)).status).toBe(403);
    }
  });

  it('another Host is refused', async () => {
    expect((await modern('tools/list', {}, { Host: 'evil.example' })).status).toBe(403);
  });

  it('GET opens no stream', async () => {
    const { status, headers } = await http(port, 'GET', '/mcp/shop');
    expect([status, headers.allow]).toEqual([405, 'POST']);
  });

  it.each(['/mcp/nope', '/mcp/..', '/mcp/%2e%2e', '/mcp/..%2F..%2Fwindows', '/mcp/shop/board', '/mcp/'])('%s is a 404', async (path) => {
    expect((await http(port, 'POST', path, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(404);
  });

  it('a batch or another protocol is refused', async () => {
    expect((await http(port, 'POST', '/mcp/shop', [])).status).toBe(400);
    expect((await http(port, 'POST', '/mcp/shop', { id: 1, method: 'ping' })).status).toBe(400);
  });

  it('a stolen session does not make an agent a human', async () => {
    await tool('create_card', { title: 'x', criteria: ['a'] });
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [] });
    const { data } = await modern('tools/call', { name: 'move_card', arguments: { card: 'K-001', stage: 'release' } }, { 'X-Kanban-Session': token });
    expect(data.result.content[0].text).toMatch(/^human_only/);
  });
});

describe('the tools', () => {
  it('every tool is described, and every argument too', async () => {
    for (const x of (await modern('tools/list')).data.result.tools) {
      expect(x.name).toMatch(/^[a-z_]+$/);
      expect(x.description.length).toBeGreaterThan(20);
      expect(x.inputSchema.additionalProperties).toBe(false);
      for (const p of Object.values<{ description: string }>(x.inputSchema.properties)) expect(p.description.length).toBeGreaterThan(5);
      for (const r of x.inputSchema.required) expect(Object.keys(x.inputSchema.properties)).toContain(r);
    }
  });

  it('a day of an agent: create, take, report, check, hand over', async () => {
    expect((await tool('create_card', { title: 'Guest checkout', criteria: ['An order goes through', 'The email is not stored'] })).created.id).toBe('K-001');
    const moved = await tool('move_card', { card: 'K-001', stage: 'build' });
    const { claim } = moved;
    expect(moved).toMatchObject({ moved: { stage: 'build' }, wip: '1 of 3' });
    const { rev } = await tool('get_card', { card: 'K-001' });
    await tool('update_card', { card: 'K-001', claim, rev, state: 'The form works', check: [1], results: [{ n: 1, got: 'Order 1001 went through' }], append_to_record: '**How to check** · /checkout', model: 'claude-opus-5-6' });
    const card = await tool('get_card', { card: 'K-001' });
    expect(card.criteria).toEqual([{ n: 1, text: 'An order goes through', done: true, result: 'Order 1001 went through', checked_by: expect.any(String) }, { n: 2, text: 'The email is not stored', done: false }]);
    expect(card.next_stage).toEqual({ stage: 'verify' });
    const silent = await tool('move_card', { card: 'K-001', stage: 'verify', claim });
    expect(silent.refused).toMatch(/^criteria_unanswered: .* 2 "The email is not stored"\. .* also needs own_decisions\.$/);
    await tool('update_card', { card: 'K-001', claim, rev: card.rev, needs_human: [2], results: [{ n: 2, got: 'Look into the table of orders the next day' }] });
    expect((await tool('move_card', { card: 'K-001', stage: 'verify', claim })).refused).toMatch(/^own_decisions_required/);
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: ['The email is deleted at night, not at once'], claim });
    expect((await tool('get_card', { card: 'K-001' })).history.at(-1)).toMatchObject({ to: 'verify', own_decisions: ['The email is deleted at night, not at once'] });
    expect((await tool('get_card', { card: 'K-001' })).next_stage.refused).toMatch(/^human_only/);
    expect(log().map((e) => [e.action, e.actor, e.agent.name, e.agent.model])).toEqual([
      ['create', 'agent', 'test-agent 1.0', null],
      ['move', 'agent', 'test-agent 1.0', null],
      ['update', 'agent', 'test-agent 1.0', 'claude-opus-5-6'],
      ['move', 'agent', 'test-agent 1.0', null],
      ['update', 'agent', 'test-agent 1.0', null],
      ['move', 'agent', 'test-agent 1.0', null],
      ['move', 'agent', 'test-agent 1.0', null],
    ]);
  });

  it('a card that came back tells the next agent why, and an agent that sends one back says why too', async () => {
    await tool('create_card', { title: 'x', criteria: ['a'] });
    const check = async () => tool('update_card', { card: 'K-001', check: [1], results: [{ n: 1, got: '40 of 40' }], rev: (await tool('get_card', { card: 'K-001' })).rev });
    await check();
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [] });
    expect((await human('POST', '/cards/K-001/move', { stage: 'build', before_id: null })).data.error.code).toBe('return_reason_required');
    expect((await human('POST', '/cards/K-001/move', { stage: 'build', before_id: null, reason: 'No test' })).status).toBe(200);
    expect((await tool('get_card', { card: 'K-001' })).history.at(-1)).toMatchObject({ from: 'verify', to: 'build', reason: 'No test' });
    expect((await tool('start')).journal[0].text).toContain('"No test"');
    // What was got before the return is not a check of the work as it is now.
    const { criteria, rev } = await tool('get_card', { card: 'K-001' });
    expect(criteria).toEqual([{ n: 1, text: 'a', done: true, result: '40 of 40', checked_by: 'test-agent 1.0', before_return: true }]);
    expect((await tool('list_cards')).cards[0].criteria).toBe('0/1 done, 1 checked before the return');
    expect((await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [] })).refused).toMatch(/^criteria_unanswered: .* check again: 1 "a"/);
    expect((await tool('update_card', { card: 'K-001', check: [1], rev })).refused).toMatch(/^result_required/);
    const again = await check();
    expect(again.updated.criteria).toBe('1/1 done');
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim: again.claim });
    expect((await tool('move_card', { card: 'K-001', stage: 'build' })).refused).toMatch(/^return_reason_required/);
    expect((await tool('move_card', { card: 'K-001', stage: 'build', reason: 'The test is flaky' })).moved.stage).toBe('build');
    await human('PATCH', '/cards/K-001', { patch: { stage: 'verify' } });
    expect((await human('PATCH', '/cards/K-001', { patch: { stage: 'plan' } })).data.error.code).toBe('return_reason_required');
    expect((await human('PATCH', '/cards/K-001', { patch: { stage: 'plan' }, reason: 'Wrong plan' })).data.card.history.at(-1).reason).toBe('Wrong plan');
    // The log keeps the code of the refusal, not the words.
    expect(log().filter((e) => e.refused).map((e) => e.refused)).toEqual(['return_reason_required', 'criteria_unanswered', 'result_required', 'return_reason_required', 'return_reason_required']);
    expect(JSON.stringify(log())).not.toContain('No test');
  });

  it('a move to where the card already is writes nothing and keeps the order, also in Release', async () => {
    for (const title of ['x', 'y']) await tool('create_card', { title, criteria: [title] });
    for (const id of ['K-001', 'K-002']) {
      await human('PATCH', `/cards/${id}`, { patch: { criteria: [{ text: 'a', done: true }], stage: 'verify' } });
      await human('POST', `/cards/${id}/move`, { stage: 'release', before_id: null });
    }
    const before = JSON.stringify(board());
    expect((await tool('move_card', { card: 'K-001', stage: 'release' })).already_there.id).toBe('K-001');
    expect(JSON.stringify(board())).toBe(before);
  });

  it('start says who accepts, what the human moved and what is in work, without the texts of cards', async () => {
    await tool('create_card', { title: 'First', criteria: ['a'], record: 'A long record '.repeat(50) });
    await tool('create_card', { title: 'Second' });
    await human('POST', '/cards/K-001/move', { stage: 'design', before_id: null });
    const s = await tool('start');
    expect(s).toMatchObject({ project: 'shop', in_work_total: 1, inbox_total: 1, wip: { plan: '0 of 3', build: '0 of 3' } });
    expect(s.acceptance).toContain('Only a human');
    expect(s.in_work[0]).toMatchObject({ id: 'K-001', stage: 'design' });
    expect(JSON.stringify(s)).not.toContain('A long record');
    expect(await tool('ack_journal', { ids: s.journal.map((j: { id: string }) => j.id) })).toEqual({ acknowledged: 1, left: 0 });
  });

  it('start names the sections with their size, and a long new one is refused with what there is', async () => {
    for (const section of ['Search', 'Checkout', 'Checkout']) await tool('create_card', { title: 'x', section });
    expect((await tool('start')).sections).toEqual({ Checkout: 2, Search: 1 });
    const answer = await tool('create_card', { title: 'x', section: 'Checkout, the way it was decided on 2026-10-04' });
    expect(answer.refused).toMatch(/^section_too_long: .*Already on the board: Checkout, Search\./);
  });

  it('a long row of spaces, a search of thousands of words and a tool without a name do not stop the board', async () => {
    const from = performance.now();
    expect((await tool('create_card', { title: 'x', criteria: ['x'], record: `${' '.repeat(200_000)}x` })).refused).toBeTruthy();
    expect((await tool('list_cards', { query: 'a '.repeat(200_000) })).total).toBe(0);
    expect(performance.now() - from).toBeLessThan(2000);
    for (const name of [{ toString: 1 }, null, 5]) expect((await legacy('tools/call', { name })).data.error.code).toBe(-32602);
  });

  it('list_cards finds by words and pages', async () => {
    for (let i = 1; i <= 5; i++) await tool('create_card', { title: `Card ${i}`, section: i % 2 ? 'Odd' : 'Even' });
    expect((await tool('list_cards', { query: 'card odd' })).total).toBe(3);
    const page = await tool('list_cards', { limit: 2, offset: 4 });
    expect([page.total, page.cards.length, page.cards[0].id]).toEqual([5, 1, 'K-005']);
  });

  it('a whole text is replaced only by someone who saw its last version', async () => {
    await tool('create_card', { title: 'x', criteria: ['a', 'b'], record: 'Written by a human' });
    expect((await tool('update_card', { card: 'K-001', record: 'Mine' })).refused).toMatch(/^stale_card/);
    expect((await tool('update_card', { card: 'K-001', criteria: ['c'], rev: 'old' })).refused).toMatch(/^stale_card/);
    const { rev } = await tool('get_card', { card: 'K-001' });
    const mine = await tool('update_card', { card: 'K-001', record: 'Mine', rev });
    expect((await tool('get_card', { card: 'K-001' })).record).toBe('Mine');
    // The rev from the last answer is enough: no need to read the card again.
    expect((await tool('update_card', { card: 'K-001', record: 'Mine again', rev: mine.rev })).updated.id).toBe('K-001');
  });

  it('a criterion a human has just put first is not checked by the number of another', async () => {
    const { rev } = await tool('create_card', { title: 'x', criteria: ['The form works'] });
    // In the same second as the read: a time stamp would not notice it.
    await human('PATCH', '/cards/K-001', { patch: { criteria: ['Security review done', 'The form works'] } });
    expect((await tool('update_card', { card: 'K-001', check: [1], rev })).refused).toMatch(/^stale_card/);
    expect((await tool('update_card', { card: 'K-001', check: [1] })).refused).toMatch(/^stale_card/);
    expect(board().cards[0].criteria.some((c: { done: boolean }) => c.done)).toBe(false);
  });

  it('a log that cannot be written stops the write, so nothing happens without a trace', async () => {
    await tool('create_card', { title: 'x' });
    const file = join(root, 'shop', 'board', 'activity.jsonl');
    rmSync(file);
    mkdirSync(file); // a folder in its place: no system lets anyone append to it, root included
    expect((await tool('create_card', { title: 'y' })).refused).toMatch(/^broken_log/);
    expect((await human('PATCH', '/cards/K-001', { patch: { title: 'z' } })).data.error.code).toBe('broken_log');
    expect(board().cards.map((c: { title: string }) => c.title)).toEqual(['x']);
  });

  it('wrong arguments are explained and write nothing', async () => {
    await tool('create_card', { title: 'x', criteria: ['a'] });
    expect((await tool('move_card', { card: 'K-001' })).refused).toContain('Missing arguments: stage');
    expect((await tool('move_card', { card: 'K-001', stage: 'done' })).refused).toContain('stage must be one of');
    expect((await tool('update_card', { card: 'K-001', stage: 'release' })).refused).toContain('Unknown arguments: stage');
    expect((await tool('update_card', { card: 'K-001', check: [7], rev: (await tool('get_card', { card: 'K-001' })).rev })).refused).toMatch(/^no_such_criterion/);
    expect((await tool('update_card', { card: 'K-001' })).refused).toMatch(/^nothing_to_change/);
    expect((await tool('get_card', { card: 'K-099' })).refused).toMatch(/^card_not_found/);
    expect(board().version).toBe(1);
  });

  it('an entry after a torn one is not lost, and the break stays visible', async () => {
    await tool('create_card', { title: 'x' });
    appendFileSync(join(root, 'shop', 'board', 'activity.jsonl'), '{"n":2,"at":"20');
    await tool('create_card', { title: 'y' });
    const { activity } = (await http(port, 'GET', '/api/tenants/shop/activity')).data;
    expect([activity.entries[0].card, activity.total, activity.broken_at]).toEqual(['K-002', 3, 2]);
  });

  it('a large card: get_card says what it is handed over with, and the next agent reads what was said', async () => {
    await tool('create_card', { title: 'x', track: 'full', data_class: 'personal', criteria: ['a'] });
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    expect((await tool('get_card', { card: 'K-001' })).hand_over_with).toEqual(['solution', 'review', 'risks', 'own_decisions']);
    const hand = (more: object) => tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim, ...more });
    await tool('update_card', { card: 'K-001', check: [1], results: [{ n: 1, got: '40 of 40' }], rev: (await tool('get_card', { card: 'K-001' })).rev, claim });
    expect((await hand({ solution: 'A nightly job' })).refused).toMatch(/^report_required: .* with review, risks,/);
    expect(log().at(-1)).toMatchObject({ card: 'K-001', refused: 'report_required' });
    expect((await hand(REPORT)).moved.stage).toBe('verify');
    const card = await tool('get_card', { card: 'K-001' });
    expect(card.hand_over).toEqual({ at: expect.any(String), by: 'test-agent 1.0', ...REPORT });
    expect(card.hand_over_with).toBeUndefined();
    // Not in the project: neither in the board file nor in any other.
    expect(readFileSync(join(root, 'shop', 'board', 'tasks.json'), 'utf8')).not.toContain(REPORT.solution);
    expect(readdirSync(join(root, 'shop'))).toEqual(['board']);
  });

  it('many criteria on one card: nothing is refused, the agent is told to propose a split', async () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => `criterion ${i + 1}`);
    expect((await tool('create_card', { title: 'x', criteria: list(7) })).advice).toBeUndefined();
    const { created, advice } = await tool('create_card', { title: 'y', criteria: list(11) });
    expect(created.id).toBe('K-002');
    expect(advice).toMatch(/^11 criteria .* propose to the human/);
    expect((await tool('update_card', { card: 'K-001', add_criteria: ['criterion 8'] })).advice).toMatch(/^8 criteria/);
    // Said when the list is written, not with every later word about the card.
    expect((await tool('update_card', { card: 'K-002', state: 'going' })).advice).toBeUndefined();
    expect((await tool('start')).how_to_work.join(' ')).toMatch(/usually 3 to 7/);
  });

  it('a question to the human: asked, answered on the page, read in the journal and on the card', async () => {
    await tool('create_card', { title: 'Fonts', criteria: ['fast'] });
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    const asked = await tool('ask_human', { card: 'K-001', question: 'Which font goes first?', options: ['The brand one', 'A system one'], advice: 2, claim });
    expect(asked).toMatchObject({ asked: 1, claim });
    expect(asked.now).toContain('K-001');
    expect((await tool('list_cards', {})).cards[0].waits_for_human).toEqual(['Which font goes first?']);
    expect((await tool('get_card', { card: 'K-001' })).questions).toEqual([expect.objectContaining({ n: 1, question: 'Which font goes first?', options: ['The brand one', 'A system one'], advice: 2 })]);
    expect((await human('POST', '/cards/K-001/questions/1/answer', { answer: 'A system one' })).status).toBe(200);
    expect((await tool('start')).journal[0].text).toContain('"Which font goes first?" - "A system one"');
    expect((await tool('get_card', { card: 'K-001' })).questions).toEqual([{ n: 1, question: 'Which font goes first?', answer: 'A system one', from: 'the human, on the board page' }]);
    expect((await tool('list_cards', {})).cards[0].waits_for_human).toBeUndefined();
    expect(log().filter((e) => ['ask', 'answer'].includes(e.action)).map((e) => [e.action, e.actor, e.fields])).toEqual([['ask', 'agent', []], ['answer', 'human', []]]);
  });

  it('an agent closes a question with a quote or takes it back, and does not pass a quote off as the human', async () => {
    await tool('create_card', { title: 'Fonts', criteria: ['fast'] });
    const ask = { card: 'K-001', question: 'Which font goes first?', options: ['The brand one', 'A system one'] };
    await tool('ask_human', ask);
    await tool('ask_human', ask);
    for (const args of [{}, { said: 'yes', not_needed: 'no' }]) expect((await tool('close_question', { card: 'K-001', question: 1, ...args })).refused).toMatch(/^invalid_arguments/);
    expect(await tool('close_question', { card: 'K-001', question: 1, said: 'take the system one' })).toMatchObject({ closed: 1 });
    expect(await tool('close_question', { card: 'K-001', question: 2, not_needed: 'It was the same question' })).toMatchObject({ closed: 2 });
    const { questions } = await tool('get_card', { card: 'K-001' });
    expect(questions).toEqual([{ n: 1, question: 'Which font goes first?', answer: 'take the system one', from: 'the human, quoted by test-agent 1.0' }]);
    expect((await tool('start')).journal).toEqual([]);
    expect((await tool('ask_human', { ...ask, options: ['Yes'] })).refused).toMatch(/^invalid_options/);
  });

  it('a card another agent holds is not asked about, and a page without a session answers nothing', async () => {
    await tool('create_card', { title: 'Fonts', criteria: ['fast'] });
    await tool('move_card', { card: 'K-001', stage: 'build' });
    const ask = { question: 'Which font goes first?', options: ['The brand one', 'A system one'] };
    expect((await tool('ask_human', { card: 'K-001', ...ask })).refused).toMatch(/^card_taken/);
    const path = '/api/tenants/shop/cards/K-001/questions';
    expect((await http(port, 'POST', path, ask, asHuman(port, token))).data.error.code).toBe('agent_only');
    expect((await http(port, 'POST', `${path}/1/answer`, { answer: 'x' }, { Origin: `http://127.0.0.1:${port}` })).data.error.code).toBe('sign_in_required');
    expect((await human('POST', '/cards/K-001/questions/1/answer', { answer: 'x' })).data.error.code).toBe('question_not_found');
  });

  it('a long state or next: it is saved as sent, and the agent is told to shorten it', async () => {
    await tool('create_card', { title: 'x', criteria: ['a'], state: 'Two screens are done, the third is in work' });
    const long = 'Tests pass, commit 1234567; '.repeat(8).trim();
    const { advice } = await tool('update_card', { card: 'K-001', state: long, next: 'Look at the third screen' });
    expect(advice).toMatch(new RegExp(`^state is ${long.length} characters long`));
    expect(advice).not.toMatch(/next is/);
    expect((await tool('get_card', { card: 'K-001' })).state).toBe(long);
    // Only about what is sent now: another write is not a reason to repeat it.
    expect((await tool('update_card', { card: 'K-001', next: 'Look at it' })).advice).toBeUndefined();
    expect((await tool('create_card', { title: 'y', next: long })).advice).toMatch(/^next is/);
  });

  it('a card tells the agent what it was expected to cost, and prices that cannot be read do not stop the work', async () => {
    await tool('create_card', { title: 'x', criteria: ['a'], estimate_tokens: 40_000_000 });
    await tool('move_card', { card: 'K-001', stage: 'build' });
    expect((await tool('get_card', { card: 'K-001' })).forecast).toBe('about 40M tokens');
    writeFileSync(join(root, 'shop', 'board', 'usage.json'), '{');
    await tool('create_card', { title: 'y', criteria: ['a'], estimate_tokens: 40_000_000 });
    expect((await tool('move_card', { card: 'K-002', stage: 'build' })).moved.stage).toBe('build');
    expect((await tool('get_card', { card: 'K-002' })).forecast).toBeUndefined();
  });

  it('one address, one project', async () => {
    await tool('create_card', { title: 'x' });
    expect((await tool('start', {}, 'billing')).inbox_total).toBe(0);
  });
});

describe('acceptance', () => {
  it('is never the act of an agent, whatever words it quotes and whatever an old board file says', async () => {
    const { rev } = await tool('create_card', { title: 'x', criteria: ['a'] });
    await tool('update_card', { card: 'K-001', check: [1], results: [{ n: 1, got: 'It works' }], rev });
    await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [] });
    const path = join(root, 'shop', 'board', 'tasks.json');
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), accept_by: 'word' }));
    expect((await tool('start')).acceptance).toMatch(/^Only a human/);
    expect((await tool('move_card', { card: 'K-001', stage: 'release' })).refused).toMatch(/^human_only/);
    expect((await tool('move_card', { card: 'K-001', stage: 'release', word: 'Accepted' })).refused).toMatch(/Unknown arguments: word/);
    const said = await http(port, 'POST', '/api/tenants/shop/cards/K-001/move', { stage: 'release', word: 'Accepted' });
    expect([said.status, said.data.error.code]).toEqual([403, 'human_only']);
    expect((await human('PATCH', '/acceptance', { accept_by: 'word' })).status).toBe(404); // no address to switch it on
    expect((await human('POST', '/cards/K-001/move', { stage: 'release' })).data.board).toMatchObject({ cards: [{ stage: 'release' }] });
    expect(board()).not.toHaveProperty('accept_by'); // the next write leaves the old setting out
  });
});
