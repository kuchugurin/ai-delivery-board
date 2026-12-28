// What the board keeps of every hand-over, in a real file and over real HTTP.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { BoardDb } from '../server/db';
import { Store } from '../server/store';
import { unheardIn } from '../src/domain/waiting';
import { REPORT, asHuman, http, signedIn } from './helpers';

let root: string;
let file: string;
let db: BoardDb;
let server: Server;
let port: number;
let token: string;

const listen = async () => {
  const auth = signedIn();
  token = auth.token;
  db = new BoardDb(file);
  server = createServer(createApiHandler(new Store(join(root, 'projects'), db), { projectList: join(root, 'list.json'), sessions: auth.sessions }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
};
const stop = async () => {
  await new Promise<void>((r) => server.close(() => r()));
  db.close();
};

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-hand-overs-'));
  for (const name of ['shop', 'billing']) mkdirSync(join(root, 'projects', name), { recursive: true });
  file = join(root, 'data', 'board.db');
  await listen();
});
afterEach(async () => {
  await stop();
  rmSync(root, { recursive: true, force: true });
});

const agent = (method: string, path: string, body?: unknown, project = 'shop') => http(port, method, `/api/tenants/${project}${path}`, body, { 'X-Agent-Name': 'Codex', 'X-Agent-Model': 'gpt-6-astra' });
const human = (method: string, path: string, body?: unknown) => http(port, method, `/api/tenants/shop${path}`, body, asHuman(port, token));
const kept = async (id = 'K-001') => (await agent('GET', `/cards/${id}/hand-overs`)).data.hand_overs;
const found = async (q: string, project = 'shop') => (await agent('GET', `/hand-overs?q=${encodeURIComponent(q)}`, undefined, project)).data.cards;
/** A card is handed over with a word on every criterion: here the honest one, that nobody has checked it. */
const OPEN = { text: 'An order goes through', result: 'No test shop here' };
const make = (card: object = {}, project = 'shop') => agent('POST', '/cards', { card: { title: 'Guest checkout', criteria: [OPEN], ...card } }, project);
const handOver = (more: object = {}, project = 'shop', id = 'K-001') => agent('POST', `/cards/${id}/move`, { stage: 'verify', own_decisions: ['No sorting, it was not asked for'], ...more }, project);
const tick = () => human('PATCH', '/cards/K-001', { patch: { criteria: [{ text: 'An order goes through', done: true }] } });

describe('hand-overs', () => {
  it('keeps what was said, how the criteria stood and what came of it', async () => {
    await make({ track: 'full', data_class: 'personal' });
    expect((await handOver()).data.error.code).toBe('report_required');
    expect(await kept()).toEqual([]);
    expect(existsSync(file)).toBe(false); // neither a refusal nor a look creates it
    expect((await handOver(REPORT)).status).toBe(200);
    expect(await kept()).toEqual([
      {
        ...REPORT, card: 'K-001', at: expect.any(String), agent: 'Codex', model: 'gpt-6-astra', title: 'Guest checkout', track: 'full', data_class: 'personal',
        own_decisions: ['No sorting, it was not asked for'], criteria: [{ ...OPEN, done: false, checked_by: 'Codex' }], outcome: null, outcome_at: null, outcome_note: null,
      },
    ]);
    await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'The email stays after delivery' });
    await handOver({ ...REPORT, solution: 'Deleted at once' });
    await tick();
    await human('POST', '/cards/K-001/move', { stage: 'release' });
    expect((await kept()).map((h: { solution: string; outcome: string; outcome_note: string | null }) => [h.solution, h.outcome, h.outcome_note])).toEqual([
      ['Deleted at once', 'accepted', null],
      [REPORT.solution, 'returned', 'The email stays after delivery'],
    ]);
  });

  it('a move with an edit counts as well, and a small card is kept without a report', async () => {
    await make();
    expect((await agent('PATCH', '/cards/K-001', { patch: { stage: 'verify' }, own_decisions: [] })).status).toBe(200);
    expect(await kept()).toMatchObject([{ solution: null, review: null, risks: null, own_decisions: [], agent: 'Codex' }]);
  });

  it('a card taken back from Release and accepted again keeps one line with its report', async () => {
    await make({ track: 'full' });
    await handOver(REPORT);
    await tick();
    for (const [stage, outcome] of [['release', 'accepted'], ['verify', 'reopened'], ['release', 'accepted']]) {
      expect((await human('POST', '/cards/K-001/move', { stage })).status).toBe(200);
      expect(await kept()).toMatchObject([{ solution: REPORT.solution, outcome }]);
    }
  });

  it('a large card that a human brought to Verify is accepted, and it is seen that there was no report', async () => {
    await make({ track: 'full' });
    await human('POST', '/cards/K-001/move', { stage: 'verify' });
    await tick();
    expect((await human('POST', '/cards/K-001/move', { stage: 'release' })).status).toBe(200);
    expect(await kept()).toMatchObject([{ agent: null, solution: null, outcome: 'accepted' }]);
  });

  it('a card handed over before the database was there gets its line when it is decided', async () => {
    await make({ track: 'full' });
    await handOver(REPORT);
    await tick();
    await stop();
    rmSync(join(root, 'data'), { recursive: true });
    await listen();
    expect((await human('POST', '/cards/K-001/move', { stage: 'release' })).status).toBe(200);
    expect(await kept()).toMatchObject([{ solution: null, outcome: 'accepted', own_decisions: ['No sorting, it was not asked for'] }]);
  });

  it('comes with the agents that did the work, every program once, whoever checked or handed over', async () => {
    const as = (name: string, method: string, path: string, body: object) => http(port, method, `/api/tenants/shop/cards/K-001${path}`, body, name === '' ? {} : { 'X-Agent-Name': name });
    const authors = async () => (await agent('GET', '/cards/K-001/hand-overs')).data.authors;
    const back = () => human('POST', '/cards/K-001/move', { stage: 'build', reason: 'Not all orders' });
    await make();
    expect(await authors()).toEqual([]); // a card is not work yet
    await as('claude-code 2.1.0', 'POST', '/move', { stage: 'build' });
    await as('claude-code 2.1.0', 'PATCH', '', { patch: { state: 'Half of it' } });
    await as('claude-code 2.2.0', 'POST', '/move', { stage: 'verify', own_decisions: [] });
    await as('Codex', 'PATCH', '', { patch: { criteria: [{ text: 'An order goes through', failed: true, result: '38 of 40' }] } });
    expect(await authors()).toEqual(['claude-code 2.2.0']);
    await back();
    await as('Cursor', 'PATCH', '', { patch: { state: 'The rest of it' } });
    await as('', 'PATCH', '', { patch: { state: 'And a little more' } });
    await human('POST', '/cards/K-001/move', { stage: 'verify' });
    expect(await authors()).toEqual(['claude-code 2.2.0', 'Cursor', '']);
    // The log is not here, as on a board that was brought from elsewhere: the last one that handed over is the one that is known.
    await back();
    await as('Codex', 'PATCH', '', { own_decisions: [], patch: { stage: 'verify', criteria: [{ text: 'An order goes through', done: true, result: '40 of 40' }] } });
    rmSync(join(root, 'projects', 'shop', 'board', 'activity.jsonl'));
    expect(await authors()).toEqual(['Codex']);
  });

  it('an agent that repairs what it has sent back is one of those who did it, and so is each name of one program', async () => {
    const as = (name: string, method: string, path: string, body: object) => http(port, method, `/api/tenants/shop/cards/K-001${path}`, body, { 'X-Agent-Name': name });
    const authors = async () => (await agent('GET', '/cards/K-001/hand-overs')).data.authors;
    /** Both criteria, the second as it stands: a mark that was not sent is not a new one. */
    const works = (result: string) => ({ patch: { criteria: [{ text: 'An order goes through', done: true, result }, { text: 'On a phone too' }] } });
    await make({ criteria: ['An order goes through', { text: 'On a phone too', result: 'No phone here' }] });
    await as('claude-code 2.1.0', 'POST', '/move', { stage: 'build' });
    await as('claude-code 2.1.0', 'PATCH', '', works('40 of 40'));
    await as('claude-ai', 'POST', '/move', { stage: 'verify', own_decisions: [] });
    expect(await authors()).toEqual(['claude-code 2.1.0', 'claude-ai']);
    await as('Codex', 'POST', '/move', { stage: 'build', reason: 'Not on a phone' });
    await as('Codex', 'PATCH', '', { patch: { state: 'The button is hidden there' } });
    expect(await authors()).toEqual(['claude-code 2.1.0', 'claude-ai']);
    // The words of a check, written after the card was sent back and once more.
    for (const result of ['the button is hidden', 'on a tablet as well']) await as('Codex', 'PATCH', '', { patch: { criteria: [{ text: 'An order goes through', done: true }, { text: 'On a phone too', failed: true, result }] } });
    expect(await authors()).toEqual(['claude-code 2.1.0', 'claude-ai']);
    // What it has done itself, while the other mark still does not hold.
    await as('Codex', 'PATCH', '', works('41 of 41'));
    await human('POST', '/cards/K-001/move', { stage: 'verify' });
    expect(await authors()).toEqual(['claude-code 2.1.0', 'claude-ai', 'Codex']);
    // In the log a mark that does not hold has a name of its own, and only in the line that has set it.
    const lines = (await agent('GET', '/activity')).data.activity.entries as { agent: { name: string } | null; action: string; fields: string[] }[];
    expect(lines.filter((e) => e.agent?.name === 'Codex' && e.action === 'update').map((e) => e.fields)).toEqual([['criteria'], ['criteria', 'failed'], ['criteria', 'failed'], ['state']]);
  });

  it('an agent that sent the work back and left a note has not done it, and neither has one that put the card in order', async () => {
    const as = (name: string, method: string, path: string, body: object) => http(port, method, `/api/tenants/shop/cards/K-001${path}`, body, { 'X-Agent-Name': name });
    const story = async () => (await agent('GET', '/cards/K-001/hand-overs')).data;
    await make();
    await as('claude-code 2.1.0', 'POST', '/move', { stage: 'build' });
    await as('Cursor', 'PATCH', '', { patch: { section: 'Orders' } });
    expect((await story()).since_return).toBeNull();
    await as('claude-code 2.1.0', 'POST', '/move', { stage: 'verify', own_decisions: [] });
    await tick();
    await as('Codex', 'POST', '/move', { stage: 'build', reason: '38 of 40' });
    // The board has said of the mark that it is old now. Nobody has written that.
    expect((await agent('GET', '/board')).data.board.cards[0].criteria).toMatchObject([{ done: true, before_return: true }]);
    expect(await story()).toMatchObject({ authors: ['claude-code 2.1.0'], since_return: { heard: true, fields: [] } });
    await as('Codex', 'PATCH', '', { patch: { state: 'Two orders are lost' } });
    expect(await story()).toMatchObject({ authors: ['claude-code 2.1.0'], since_return: { heard: true, fields: ['state'] } });
    expect((await story()).since_return.at).toMatch(/^\d{4}-\d\d-\d\dT[\d:]+[+-]\d\d:\d\d$/);
    // It went on with the work by itself.
    await as('Codex', 'PATCH', '', { patch: { criteria: [{ text: 'An order goes through', done: true, result: '40 of 40' }] } });
    await as('Codex', 'PATCH', '', { patch: { state: 'Nothing is lost' } });
    await as('Codex', 'POST', '/move', { stage: 'verify', own_decisions: [] });
    expect((await story()).authors).toEqual(['claude-code 2.1.0', 'Codex']);
    await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'Not all orders' });
    await human('PATCH', '/cards/K-001', { patch: { next: 'First the lost ones' } });
    expect((await story()).since_return).toEqual({ at: expect.any(String), until: expect.any(String), heard: false, fields: ['next'] });
    // The rule of another agent is stricter than these words, and stays so: whoever wrote to the card in Build does not check it.
    await human('PATCH', '/cards/K-001', { patch: { criteria: [{ text: 'An order goes through', done: false, check_by: 'other_agent' }] } });
    await human('POST', '/cards/K-001/move', { stage: 'verify' });
    expect((await as('Cursor', 'PATCH', '', { patch: { criteria: [{ text: 'An order goes through', done: true, result: '40 of 40', check_by: 'other_agent' }] } })).status).toBe(403);
  });

  it('the log names the criteria when a check is made again with the same result, and not when the card is sent back', async () => {
    const same = { patch: { criteria: [{ text: 'An order goes through', done: true, result: '40 of 40' }] } };
    await make();
    await agent('PATCH', '/cards/K-001', same);
    await handOver();
    await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'Not all orders' });
    await agent('PATCH', '/cards/K-001', same);
    await handOver();
    await human('PATCH', '/cards/K-001', { patch: { stage: 'build' }, reason: 'Once more' });
    const lines = (await agent('GET', '/activity')).data.activity.entries as { action: string; to: string; fields: string[] }[];
    expect(lines.reverse().map((e) => [e.action, e.to, e.fields])).toEqual([
      ['create', 'inbox', []], ['update', 'inbox', ['criteria']], ['move', 'verify', []], ['move', 'build', []], ['update', 'build', ['criteria']], ['move', 'verify', []], ['update', 'build', []],
    ]);
  });

  it('and of what the human has decided, the log and the journal say which of it no agent has heard', async () => {
    // As the page counts it, from the board and the log of a running server: their clocks are a moment apart.
    const unheard = async () => {
      const [{ data: is }, { data: log }] = [await agent('GET', '/board'), await agent('GET', '/activity')];
      return unheardIn('shop', is.board, log.activity.entries).map((u) => [u.id, u.question]);
    };
    const ask = () => agent('POST', '/cards/K-001/questions', { question: 'Is a guest asked for a phone number?', options: ['Yes', 'No'] });
    await make();
    await handOver();
    expect(await unheard()).toEqual([]);
    const back = await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'Not all lists' });
    // The answer of the board has the card as it was written: the page keeps its time with the decision.
    expect(back.data.card.updated_at).toBe(back.data.card.history.at(-1).at);
    await human('PATCH', '/cards/K-001', { patch: { section: 'Orders' } });
    expect((await agent('POST', '/cards/K-001/move', { stage: 'release' })).data.error).toBeDefined(); // refused, and nothing was written
    expect(await unheard()).toEqual([['K-001', null]]);
    await ask();
    expect(await unheard()).toEqual([]);
    const answer = await human('POST', '/cards/K-001/questions/1/answer', { answer: 'No' });
    expect(answer.data.card.updated_at).toBe(answer.data.card.questions[0].closed_at);
    expect(await unheard()).toEqual([['K-001', 1]]);
    await agent('POST', '/journal/ack', { ids: (await agent('GET', '/journal')).data.journal.map((j: { id: string }) => j.id) });
    expect(await unheard()).toEqual([]);
  });

  it('is found by any of its words, in any case, and only in its own project', async () => {
    await make();
    await handOver({ solution: 'Письмо удаляет ночная задача' });
    await make({ title: 'Invoices' }, 'billing');
    await handOver({}, 'billing');
    expect(await found('НОЧНАЯ письмо')).toEqual(['K-001']);
    expect(await found('no sorting')).toEqual(['K-001']);
    expect(await found('codex')).toEqual(['K-001']);
    expect(await found('nothing of the kind')).toEqual([]);
    expect(await found('100%')).toEqual([]);
    expect(await found('')).toEqual([]);
    expect(await found('ночная', 'billing')).toEqual([]);
    expect((await agent('GET', '/hand-overs?q=x', undefined, 'nobody')).status).toBe(404);
    expect((await agent('GET', '/cards/K-099/hand-overs')).status).toBe(404);
  });

  it('belongs to a team of a tenant from the first line on', async () => {
    await make();
    await handOver();
    await make({}, 'billing');
    await handOver({}, 'billing');
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const look = new DatabaseSync(file, { readOnly: true });
    const rows = look.prepare('SELECT t.name AS tenant, m.name AS team, p.name AS project FROM hand_overs h JOIN teams m ON m.id = h.team_id JOIN tenants t ON t.id = m.tenant_id JOIN projects p ON p.id = h.project_id ORDER BY h.id').all();
    look.close();
    expect(rows).toEqual(['shop', 'billing'].map((project) => ({ tenant: 'default', team: 'default', project })));
  });

  it('the board and the database change together: a board that was not written leaves no line', async () => {
    await make();
    // A folder in the place of the file that the board is written to first.
    mkdirSync(join(root, 'projects', 'shop', 'board', `.tasks.json.${process.pid}.tmp`));
    expect((await handOver()).status).toBe(500);
    expect(await kept()).toEqual([]);
    rmSync(join(root, 'projects', 'shop', 'board', `.tasks.json.${process.pid}.tmp`), { recursive: true });
    expect((await handOver()).status).toBe(200);
    expect(await kept()).toHaveLength(1);
  });

  it('a database that cannot be read is not written over, and the card stays where it was', async () => {
    mkdirSync(join(root, 'data'));
    writeFileSync(file, 'not a database, but long enough to be looked at '.repeat(40));
    const was = readFileSync(file, 'utf8');
    await make();
    expect((await handOver()).data.error.code).toBe('broken_db');
    expect((await agent('GET', '/board')).data.board.cards[0].stage).toBe('inbox');
    expect(readFileSync(file, 'utf8')).toBe(was);
  });
});
