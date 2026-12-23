// What the board keeps of every hand-over, in a real file and over real HTTP.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { HandOvers } from '../server/hand-overs';
import { Store } from '../server/store';
import { REPORT, asHuman, http, signedIn } from './helpers';

let root: string;
let file: string;
let db: HandOvers;
let server: Server;
let port: number;
let token: string;

const listen = async () => {
  const auth = signedIn();
  token = auth.token;
  db = new HandOvers(file);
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
const make = (card: object = {}, project = 'shop') => agent('POST', '/cards', { card: { title: 'Guest checkout', criteria: ['An order goes through'], ...card } }, project);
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
        own_decisions: ['No sorting, it was not asked for'], criteria: [{ text: 'An order goes through', done: false }], outcome: null, outcome_at: null, outcome_note: null,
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

  it('one copy a day lies next to the file and can be opened', async () => {
    await make();
    await handOver(REPORT);
    await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'Again' });
    const copy = `${file}.copy`;
    const first = statSync(copy).mtimeMs;
    const old = new HandOvers(copy);
    expect(old.find('shop', 'nightly')).toEqual(['K-001']);
    old.close();
    await handOver(REPORT);
    expect(statSync(copy).mtimeMs).toBe(first);
    const yesterday = new Date(Date.now() - 25 * 3_600_000);
    utimesSync(copy, yesterday, yesterday);
    await human('POST', '/cards/K-001/move', { stage: 'build', reason: 'And again' });
    expect(Date.now() - statSync(copy).mtimeMs).toBeLessThan(60_000);
  });
});
