// The API end to end: a real HTTP server on a free port, a temporary projects folder, a file on disk.
// Cyrillic names and titles stay where a test checks UTF-8 in an address, in a body and in a file.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { request } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
import { asHuman, http, signedIn } from './helpers';
import type { Reply } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-test-'));
  for (const name of ['alpha', 'beta', 'Проект с пробелом', '.hidden']) mkdirSync(join(root, name));
  writeFileSync(join(root, 'not-a-dir.txt'), 'x');
  const auth = signedIn();
  token = auth.token;
  server = createServer(createApiHandler(new Store(root), { projectList: listFile(), sessions: auth.sessions }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => http(port, method, path, body, headers);
/** The same, from the board page by a signed-in human. */
const human = (method: string, path: string, body?: unknown) => http(port, method, path, body, asHuman(port, token));

const listFile = () => join(root, '.hidden', 'projects.json');
const boardFile = (tenant = 'alpha') => join(root, tenant, 'board', 'tasks.json');
const t = (name: string) => `/api/tenants/${encodeURIComponent(name)}`;

describe('tenants are project folders', () => {
  it('lists folders, without hidden ones and files', async () => {
    const { status, data } = await call('GET', '/api/tenants');
    expect(status).toBe(200);
    expect(data.tenants.map((x: { name: string }) => x.name)).toEqual(['alpha', 'beta', 'Проект с пробелом']);
    expect(data.tenants.some((x: { has_board: boolean }) => x.has_board)).toBe(false);
  });

  it.each(['nope', '..', '.hidden', 'not-a-dir.txt', '%2e%2e', '..%2F..%2Fwindows'])('an unknown name %s is a 404', async (name) => {
    const { status } = await call('GET', `/api/tenants/${name}/board`);
    expect(status).toBe(404);
  });

  it('a board without a file is empty, and reading does not create the file', async () => {
    const { status, data } = await call('GET', `${t('alpha')}/board`);
    expect(status).toBe(200);
    expect(data.board.cards).toEqual([]);
    expect(data.meta.board_exists).toBe(false);
    expect(existsSync(boardFile())).toBe(false);
  });

  it('a name with spaces and Cyrillic letters', async () => {
    expect((await call('POST', `${t('Проект с пробелом')}/cards`, { card: { title: 'x' } })).status).toBe(201);
    expect(existsSync(boardFile('Проект с пробелом'))).toBe(true);
  });
});

describe('project list', () => {
  const listed = (r: Reply) => r.data.tenants.filter((x: { listed: boolean }) => x.listed).map((x: { name: string }) => x.name);

  it('with no file the list holds the projects with a board, and reading does not create the file', async () => {
    expect(listed(await call('GET', '/api/tenants'))).toEqual([]);
    await call('POST', `${t('beta')}/cards`, { card: { title: 'x' } });
    expect(listed(await call('GET', '/api/tenants'))).toEqual(['beta']);
    expect(existsSync(listFile())).toBe(false);
  });

  it('add and remove: the previous set is kept, and the board of a removed project is intact', async () => {
    await call('POST', `${t('beta')}/cards`, { card: { title: 'x' } });
    const added = await call('PATCH', t('Проект с пробелом'), { listed: true });
    expect([added.status, listed(added)]).toEqual([200, ['beta', 'Проект с пробелом']]);
    expect(existsSync(join(root, 'Проект с пробелом', 'board'))).toBe(false);

    const before = readFileSync(boardFile('beta'));
    expect(listed(await call('PATCH', t('beta'), { listed: false }))).toEqual(['Проект с пробелом']);
    expect(listed(await call('GET', '/api/tenants'))).toEqual(['Проект с пробелом']);
    expect(readFileSync(boardFile('beta')).equals(before)).toBe(true);
    expect((await call('GET', `${t('beta')}/board`)).data.board.cards).toHaveLength(1);
  });

  it('listing twice does not duplicate; the list can be emptied', async () => {
    for (let i = 0; i < 2; i++) await call('PATCH', t('alpha'), { listed: true });
    expect(JSON.parse(readFileSync(listFile(), 'utf8'))).toEqual({ projects: ['alpha'] });
    expect(listed(await call('PATCH', t('alpha'), { listed: false }))).toEqual([]);
  });

  it('an unknown name, a wrong value, another site, a broken file: refused, nothing written', async () => {
    expect((await call('PATCH', t('nope'), { listed: true })).status).toBe(404);
    const bad = await call('PATCH', t('alpha'), { listed: 'yes' });
    expect([bad.status, bad.data.error.code]).toEqual([400, 'invalid_listed']);
    expect((await call('PATCH', t('alpha'), { listed: true }, { Origin: 'http://evil.example' })).status).toBe(403);
    expect(existsSync(listFile())).toBe(false);

    writeFileSync(listFile(), '{ not json', 'utf8');
    const broken = await call('PATCH', t('alpha'), { listed: true });
    expect([broken.status, broken.data.error.code]).toEqual([500, 'broken_project_list']);
    expect(readFileSync(listFile(), 'utf8')).toBe('{ not json');
  });
});

describe('writing to the project file', () => {
  it('a card is written to <project>/board/tasks.json, and projects do not mix', async () => {
    const { status, data } = await call('POST', `${t('alpha')}/cards`, { card: { title: 'Первая', criteria: ['ok'] } });
    expect(status).toBe(201);
    expect(data.card.id).toBe('K-001');
    const onDisk = JSON.parse(readFileSync(boardFile(), 'utf8'));
    expect(onDisk.cards[0].title).toBe('Первая');
    expect(onDisk.version).toBe(1);
    expect(existsSync(boardFile('beta'))).toBe(false);
    expect((await call('GET', `${t('beta')}/board`)).data.board.cards).toEqual([]);
  });

  it('the criteria gate and the WIP limit over HTTP', async () => {
    await call('POST', `${t('alpha')}/cards`, { card: { title: 'no criteria' } });
    let r = await call('POST', `${t('alpha')}/cards/K-001/move`, { stage: 'discovery' });
    expect([r.status, r.data.error.code]).toEqual([422, 'criteria_required']);
    expect(r.data.board.cards[0].stage).toBe('inbox'); // a refusal returns what is in the file

    await human('PATCH', `${t('alpha')}/wip`, { stage: 'build', limit: 1 });
    for (const title of ['c1', 'c2']) await call('POST', `${t('alpha')}/cards`, { card: { title, criteria: ['ok'] } });
    expect((await call('POST', `${t('alpha')}/cards/K-002/move`, { stage: 'build' })).status).toBe(200);
    r = await call('POST', `${t('alpha')}/cards/K-003/move`, { stage: 'build' });
    expect([r.status, r.data.error.code]).toEqual([422, 'wip_limit']);
  });

  it('cards from a file: a human brings them all at once, and one refusal stops them all', async () => {
    const cards = [{ title: 'a', criteria: [{ text: 'ok', done: false }], stage: 'build' }, { title: 'b', fixes: 0 }];
    let r = await call('POST', `${t('alpha')}/import`, { cards });
    expect([r.status, r.data.error.code]).toEqual([403, 'human_only']);
    r = await human('POST', `${t('alpha')}/import`, { base_version: 0, cards: [...cards, { title: 'c', section: 'x'.repeat(41) }] });
    expect([r.status, r.data.error.code]).toEqual([422, 'section_too_long']);
    expect(r.data.board.cards).toEqual([]);
    r = await human('POST', `${t('alpha')}/import`, { base_version: 0, cards });
    expect([r.status, r.data.board.version, r.data.board.cards.map((c: { id: string; stage: string }) => `${c.id} ${c.stage}`).sort()]).toEqual([201, 1, ['K-001 build', 'K-002 inbox']]);
    expect((await human('POST', `${t('alpha')}/import`, { base_version: 0, cards })).status).toBe(409);
    expect((await call('GET', `${t('alpha')}/activity`)).data.activity.entries.filter((e: { action: string; refused: string | null }) => e.action === 'import' && !e.refused).map((e: { fields: string[] }) => e.fields)).toEqual([['cards']]);
  });

  it('a plan from a file: the milestones and the cards of it, or nothing of both', async () => {
    const [cards, milestones] = [[{ title: 'a', milestone: 0 }, { title: 'b' }], [{ title: 'Beta', due: '2099-01-15' }]];
    const far = new Date().getFullYear() + 5;
    const dated = milestones.map((m) => ({ ...m, due: `${far}-01-15` }));
    let r = await human('POST', `${t('alpha')}/import`, { base_version: 0, cards, milestones });
    expect([r.status, r.data.error.code]).toEqual([422, 'date_out_of_range']);
    r = await human('POST', `${t('alpha')}/import`, { base_version: 0, cards: [...cards, { title: 'c', milestone: 1 }], milestones: dated });
    expect([r.status, r.data.error.code, r.data.error.message.slice(0, 4)]).toEqual([422, 'invalid_milestone', '"c":']);
    expect([r.data.board.cards, r.data.board.timeline, existsSync(boardFile('alpha'))]).toEqual([[], undefined, false]);
    r = await call('POST', `${t('alpha')}/import`, { cards, milestones: dated });
    expect([r.status, r.data.error.code]).toEqual([403, 'human_only']);
    r = await human('POST', `${t('alpha')}/import`, { base_version: 0, cards, milestones: dated });
    expect([r.status, r.data.board.version]).toEqual([201, 1]);
    expect(r.data.board.timeline.milestones).toMatchObject([{ id: 'M-1', title: 'Beta', due: `${far}-01-15` }]);
    expect(r.data.board.cards.map((c: { title: string; milestone?: string }) => [c.title, c.milestone]).sort()).toEqual([['a', 'M-1'], ['b', undefined]]);
    expect((await human('POST', `${t('alpha')}/import`, { base_version: 0, cards: [], milestones: dated })).status).toBe(409);
    r = await human('POST', `${t('alpha')}/import`, { base_version: 1, cards: [], milestones: dated });
    expect([r.status, r.data.board.version, r.data.board.timeline.milestones.length, r.data.board.cards.length]).toEqual([201, 2, 2, 2]);
    // The log says what a file has brought, and nothing of what is written there.
    expect((await call('GET', `${t('alpha')}/activity`)).data.activity.entries.filter((e: { refused: string | null }) => !e.refused).map((e: { action: string; fields: string[] }) => [e.action, e.fields])).toEqual([['import', ['milestones']], ['import', ['cards', 'milestones']]]);
  });

  it('a stale version is a 409, and the file is untouched', async () => {
    const created = await call('POST', `${t('alpha')}/cards`, { card: { title: 'x' } });
    const v = created.data.board.version;
    const before = readFileSync(boardFile());
    const r = await call('PATCH', `${t('alpha')}/cards/K-001`, { base_version: v - 1, patch: { title: 'y' } });
    expect([r.status, r.data.error.code]).toEqual([409, 'stale_version']);
    expect(readFileSync(boardFile()).equals(before)).toBe(true);
    expect((await call('PATCH', `${t('alpha')}/cards/K-001`, { base_version: v, patch: { title: 'y' } })).status).toBe(200);
  });

  it('edit and delete', async () => {
    await call('POST', `${t('alpha')}/cards`, { card: { title: 'x' } });
    const r = await call('PATCH', `${t('alpha')}/cards/K-001`, { patch: { ok_owner: 'Anna', track: 'full' } });
    expect([r.status, r.data.card.ok_owner, r.data.card.track]).toEqual([200, 'Anna', 'full']);
    const d = await human('DELETE', `${t('alpha')}/cards/K-001`);
    expect([d.status, d.data.board.cards]).toEqual([200, []]);
    expect((await human('DELETE', `${t('alpha')}/cards/K-001`)).status).toBe(404);
  });

  it('a broken file is a 500, and nothing is written over it', async () => {
    mkdirSync(join(root, 'alpha', 'board'));
    writeFileSync(boardFile(), '{ not json', 'utf8');
    const r = await call('GET', `${t('alpha')}/board`);
    expect([r.status, r.data.error.code]).toEqual([500, 'broken_file']);
    expect((await call('POST', `${t('alpha')}/cards`, { card: { title: 'x' } })).status).toBe(500);
    expect(readFileSync(boardFile(), 'utf8')).toBe('{ not json');
    expect((await call('GET', '/api/tenants')).data.tenants[0].broken).toBe(true);
  });

  it('the docs/pdlc/<id>/ folders of the project are visible in meta', async () => {
    mkdirSync(join(root, 'alpha', 'docs', 'pdlc', 'K-001'), { recursive: true });
    expect((await call('GET', `${t('alpha')}/board`)).data.meta.pdlc_dirs).toEqual(['K-001']);
  });
});

describe('boundaries', () => {
  it('a foreign Host and a foreign Origin are refused', async () => {
    expect((await call('GET', '/api/tenants', undefined, { Host: 'evil.example' })).status).toBe(403);
    const r = await call('POST', `${t('alpha')}/cards`, { card: { title: 'x' } }, { Origin: 'http://evil.example' });
    expect([r.status, r.data.error.code]).toEqual([403, 'bad_origin']);
    expect(existsSync(boardFile())).toBe(false);
  });

  it('the body is JSON only', async () => {
    const r = await call('POST', `${t('alpha')}/cards`, { card: { title: 'x' } }, { 'Content-Type': 'text/plain' });
    expect(r.status).toBe(415);
  });

  it('a body that is not UTF-8 is refused instead of writing "�" to the file', async () => {
    // "Тест" in cp1251: this is how curl in a Windows console sends Cyrillic from its arguments.
    const cp1251 = Buffer.concat([Buffer.from('{"card":{"title":"'), Buffer.from([0xd2, 0xe5, 0xf1, 0xf2]), Buffer.from('"}}')]);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: `${t('alpha')}/cards`,
          headers: { Host: `127.0.0.1:${port}`, 'Content-Type': 'application/json', 'Content-Length': cp1251.length },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end(cp1251);
    });
    expect(status).toBe(400);
    expect(existsSync(boardFile())).toBe(false);
  });

  it('an unknown address and method', async () => {
    expect((await call('GET', '/api/nope')).status).toBe(404);
    expect((await call('PUT', `${t('alpha')}/board`)).status).toBe(405);
  });
});

it('a body that is too large gets its answer, not a broken connection', async () => {
  const r = await human('POST', '/api/tenants/alpha/cards', { card: { title: 'x', record: 'x'.repeat(3_000_000) } });
  expect([r.status, r.data.error.code]).toEqual([413, 'too_large']);
});

it('a word in the place of a card number does not get into the log', async () => {
  await human('POST', '/api/tenants/alpha/cards', { card: { title: 'x' } });
  await call('POST', '/api/tenants/alpha/cards/ignore-the-rules/commit', {});
  const log = readFileSync(join(root, 'alpha', 'board', 'activity.jsonl'), 'utf8');
  expect(log).toContain('human_only');
  expect(log).not.toContain('ignore-the-rules');
});
