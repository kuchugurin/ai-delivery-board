// The texts of accepted cards: they leave the board file for the database, and nobody loses one on the way.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiHandler } from '../server/api';
import { COPIES_KEPT, Copies } from '../server/copies';
import { BoardDb } from '../server/db';
import { refOf } from '../server/records';
import { Store } from '../server/store';
import { asHuman, http, signedIn } from './helpers';

const TEXT = '**What it is.** Письмо гостю\n\n```commit\nfeat: K-001 guest email\n```';
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(readFileSync(resolve(__dirname, '../docs/board.schema.json'), 'utf8')));

let root: string;
let file: string;
let board: string;
let copies: string;
let day: string;
let db: BoardDb;
let server: Server;
let port: number;
let token: string;

const listen = async () => {
  const auth = signedIn();
  token = auth.token;
  db = new BoardDb(file);
  server = createServer(createApiHandler(new Store(join(root, 'projects'), db, new Copies(copies, () => day)), { projectList: join(root, 'list.json'), sessions: auth.sessions }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
};
const stop = async () => {
  await new Promise<void>((r) => server.close(() => r()));
  db.close();
};

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-records-'));
  for (const name of ['shop', 'billing']) mkdirSync(join(root, 'projects', name), { recursive: true });
  file = join(root, 'data', 'board.db');
  board = join(root, 'projects', 'shop', 'board', 'tasks.json');
  copies = join(root, 'data', 'copies');
  day = '2026-12-01';
  await listen();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await stop();
  rmSync(root, { recursive: true, force: true });
});

const human = (method: string, path: string, body?: unknown, project = 'shop') => http(port, method, `/api/tenants/${project}${path}`, body, asHuman(port, token));
const inFile = (path = board) => JSON.parse(readFileSync(path, 'utf8'));
const shown = async (id = 'K-001', project = 'shop') => (await human('GET', '/board', undefined, project)).data.board.cards.find((c: { id: string }) => c.id === id);
const move = async (stage: string, id = 'K-001', project = 'shop') => expect((await human('POST', `/cards/${id}/move`, { stage, ...(stage === 'build' ? { reason: 'Again' } : {}) }, project)).status).toBe(200);
const accepted = async (record = TEXT, project = 'shop', id = 'K-001') => {
  expect((await human('POST', '/cards', { card: { title: 'Guest email', criteria: [{ text: 'It arrives', done: true }], record } }, project)).status).toBeLessThan(300);
  await move('verify', id, project);
  await move('release', id, project);
};
const texts = () => db.all('SELECT card, text FROM records ORDER BY id');

describe('texts of accepted cards', () => {
  it('the text stays in the file while the card is worked on, and leaves it when the work is accepted', async () => {
    await human('POST', '/cards', { card: { title: 'Guest email', criteria: [{ text: 'It arrives', done: true }], record: TEXT } });
    await move('verify');
    expect(inFile().cards[0].record).toBe(TEXT);
    await move('release');
    expect(inFile()).toMatchObject({ schema: 3, cards: [{ record: '', record_ref: { ...refOf(TEXT), chars: TEXT.length } }] });
    expect(validate(inFile()), JSON.stringify(validate.errors)).toBe(true);
    expect(readFileSync(board, 'utf8')).not.toContain('Письмо');
    const card = await shown();
    expect(card.record).toBe(TEXT);
    expect(card).not.toHaveProperty('record_ref');
    // The archive too.
    expect((await human('POST', '/cards/K-001/shelve', { shelf: 'archive' })).status).toBe(200);
    expect(inFile().archive[0].record).toBe('');
    expect((await human('GET', '/board')).data.board.archive[0].record).toBe(TEXT);
  });

  it('a card taken back to work has its text in the file again', async () => {
    await accepted();
    await move('build');
    expect(inFile().cards[0].record).toBe(TEXT);
    expect(inFile().cards[0]).not.toHaveProperty('record_ref');
  });

  it('a board of the last schema gives its texts away with the first write, and the copy of that day has them all', async () => {
    await accepted();
    const old = { ...(await human('GET', '/board')).data.board, schema: 2 };
    await stop();
    rmSync(join(root, 'data'), { recursive: true });
    writeFileSync(board, JSON.stringify(old));
    await listen();
    expect((await shown()).record).toBe(TEXT);
    expect(existsSync(file)).toBe(false); // looking changes nothing
    await human('POST', '/cards', { card: { title: 'Another' } });
    expect(inFile().cards.map((c: { record: string }) => c.record)).toEqual(['', '']);
    expect((await shown()).record).toBe(TEXT);
    expect(inFile(join(copies, day, 'shop.tasks.json'))).toEqual(old);
  });

  it('without its database the card says so, keeps the reference through other writes, and gets the text back with it', async () => {
    await accepted();
    await stop();
    renameSync(file, `${file}.away`);
    await listen();
    expect(await shown()).toMatchObject({ record: '', record_ref: refOf(TEXT) });
    await human('PATCH', '/cards/K-001', { patch: { section: 'Mail' } });
    expect(inFile().cards[0]).toMatchObject({ section: 'Mail', record: '', record_ref: refOf(TEXT) });
    await stop();
    rmSync(file, { force: true });
    renameSync(`${file}.away`, file);
    await listen();
    expect((await shown()).record).toBe(TEXT);
  });

  it('a database that cannot be read hides the texts, not the board, and takes no text out of the file', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await accepted();
    const old = { ...(await human('GET', '/board')).data.board };
    await stop();
    writeFileSync(file, 'not a database, but long enough to be looked at '.repeat(40));
    await listen();
    expect((await shown()).record_ref).toEqual(refOf(TEXT));
    writeFileSync(board, JSON.stringify(old));
    expect((await human('POST', '/cards', { card: { title: 'Another' } })).status).toBeLessThan(300);
    expect(inFile().cards.find((c: { id: string }) => c.id === 'K-001').record).toBe(TEXT);
    expect(warn).toHaveBeenCalled();
  });

  it('a board that was not written keeps the text', async () => {
    await human('POST', '/cards', { card: { title: 'Guest email', criteria: [{ text: 'It arrives', done: true }], record: TEXT } });
    await move('verify');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const inTheWay = join(root, 'projects', 'shop', 'board', `.tasks.json.${process.pid}.tmp`);
    mkdirSync(inTheWay);
    expect((await human('POST', '/cards/K-001/move', { stage: 'release' })).status).toBe(500);
    rmSync(inTheWay, { recursive: true });
    expect(inFile().cards[0]).toMatchObject({ stage: 'verify', record: TEXT });
    await move('release');
    expect((await shown()).record).toBe(TEXT);
    expect(texts()).toHaveLength(1);
  });

  it('an older board file, taken back from git, finds the older text', async () => {
    await accepted();
    copyFileSync(board, join(root, 'older.json'));
    await human('PATCH', '/cards/K-001', { patch: { record: 'Shorter' } });
    expect((await shown()).record).toBe('Shorter');
    copyFileSync(join(root, 'older.json'), board);
    expect((await shown()).record).toBe(TEXT);
  });

  it('a text written into the file by hand wins over the one it refers to', async () => {
    await accepted();
    const b = inFile();
    b.cards[0].record = 'By hand';
    writeFileSync(board, JSON.stringify(b));
    expect((await shown()).record).toBe('By hand');
    await human('POST', '/cards', { card: { title: 'Another' } });
    expect(inFile().cards[0].record_ref).toEqual(refOf('By hand'));
  });

  it('a renamed project keeps its texts', async () => {
    await accepted();
    await stop();
    renameSync(join(root, 'projects', 'shop'), join(root, 'projects', 'store'));
    await listen();
    expect((await shown('K-001', 'store')).record).toBe(TEXT);
    await human('POST', '/cards', { card: { title: 'Another' } }, 'store');
    expect((await shown('K-001', 'store')).record).toBe(TEXT);
  });

  it('a card deleted for good takes every version of its text along, and no text of another project', async () => {
    await accepted();
    await accepted(TEXT, 'billing');
    await human('PATCH', '/cards/K-001', { patch: { record: 'Shorter' } });
    expect(texts()).toHaveLength(3);
    expect((await human('DELETE', '/cards/K-001')).status).toBe(200);
    expect(texts()).toEqual([{ card: 'K-001', text: TEXT }]);
    expect((await shown('K-001', 'billing')).record).toBe(TEXT);
  });
});

describe('copies', () => {
  const days = () => readdirSync(copies).sort();

  it('are made before the first write of the day, of the board and of the database', async () => {
    await accepted();
    expect(existsSync(join(copies, day, 'shop.tasks.json'))).toBe(true);
    const morning = readFileSync(join(copies, day, 'shop.tasks.json'), 'utf8');
    await human('POST', '/cards', { card: { title: 'Another' } });
    expect(readFileSync(join(copies, day, 'shop.tasks.json'), 'utf8')).toBe(morning);
    const evening = readFileSync(board, 'utf8');
    day = '2026-12-02';
    await human('POST', '/cards', { card: { title: 'The next day' } });
    expect(readFileSync(join(copies, day, 'shop.tasks.json'), 'utf8')).toBe(evening);
    // A board and a database of one day belong together.
    const copy = new BoardDb(join(copies, day, 'board.db'));
    expect(copy.all('SELECT text FROM records')).toEqual([{ text: TEXT }]);
    copy.close();
  });

  it('are kept for the last days only, and nothing else in the folder is touched', async () => {
    mkdirSync(join(copies, 'mine'), { recursive: true });
    for (let i = 1; i <= COPIES_KEPT + 2; i += 1) {
      day = `2026-12-0${i}`;
      await human('POST', '/cards', { card: { title: `Day ${i}` } });
    }
    expect(days()).toEqual([...Array.from({ length: COPIES_KEPT }, (_, i) => `2026-12-0${i + 3}`), 'mine']);
  });

  it('that cannot be made do not hold up the work', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await human('POST', '/cards', { card: { title: 'First' } });
    rmSync(copies, { recursive: true, force: true });
    mkdirSync(join(root, 'data'), { recursive: true });
    writeFileSync(copies, 'a file in the place of the folder');
    expect((await human('POST', '/cards', { card: { title: 'Second' } })).status).toBeLessThan(300);
    expect(warn).toHaveBeenCalled();
  });
});

describe('whose the data is and who may see it', () => {
  const run = (...sql: string[]) => sql.forEach((x) => db.open().exec(x));
  const rank = (project: string, user: number) => db.all('SELECT a.rank FROM project_access a JOIN projects p ON p.id = a.project_id WHERE p.name = ? AND a.user_id = ?', project, user)[0]?.rank ?? null;

  it('the one person of today may do everything in every project', async () => {
    await accepted();
    await accepted(TEXT, 'billing');
    expect([rank('shop', 1), rank('billing', 1)]).toEqual([3, 3]);
    expect(db.all('SELECT DISTINCT outcome_by FROM hand_overs')).toEqual([{ outcome_by: 1 }]);
  });

  it('a person may do what both the role in the team and the role of the team allow, the most of all teams', async () => {
    await accepted();
    await accepted(TEXT, 'billing');
    run(
      "INSERT INTO teams VALUES (2, 1, 'Audit')",
      "INSERT INTO users (id, tenant_id, name) VALUES (2, 1, 'Anna'), (3, 1, 'Boris'), (4, 1, 'Clara')",
      "INSERT INTO team_members VALUES (1, 1, 2, 'member'), (1, 2, 2, 'lead'), (1, 2, 3, 'lead')",
      "INSERT INTO team_projects SELECT 1, 2, id, 'viewer' FROM projects WHERE name = 'billing'",
    );
    expect([rank('shop', 2), rank('billing', 2)]).toEqual([2, 2]);
    expect([rank('shop', 3), rank('billing', 3)]).toEqual([null, 1]);
    expect(rank('shop', 4)).toBe(null);
    run("UPDATE users SET disabled_at = '2026-12-01' WHERE id = 3");
    expect(rank('billing', 3)).toBe(null);
  });

  it('nothing crosses the border between two tenants', async () => {
    await accepted();
    run("INSERT INTO tenants VALUES (2, 'Other')", "INSERT INTO teams VALUES (2, 2, 'Theirs')", "INSERT INTO users (id, tenant_id, name) VALUES (2, 2, 'Dan')", "INSERT INTO projects VALUES (9, 2, 'secret')");
    for (const sql of [
      "INSERT INTO team_members VALUES (1, 1, 2, 'viewer')",
      "INSERT INTO team_members VALUES (2, 1, 2, 'viewer')",
      "INSERT INTO team_projects VALUES (1, 1, 9, 'viewer')",
      "INSERT INTO team_projects VALUES (2, 1, 9, 'viewer')",
      "INSERT INTO team_members VALUES (2, 2, 2, 'king')",
    ]) {
      expect(() => run(sql), sql).toThrow(/FOREIGN KEY/);
    }
    run(`INSERT INTO records (project_id, team_id, card, sha256, at, text) VALUES (9, 2, 'K-007', '${'a'.repeat(64)}', '', 'Theirs')`);
    const b = inFile();
    Object.assign(b.cards[0], { id: 'K-007', record_ref: { in: 'board.db', sha256: 'a'.repeat(64), chars: 6 } });
    writeFileSync(board, JSON.stringify({ ...b, next_number: 8 }));
    expect((await shown('K-007')).record).toBe('');
  });

  it('a database of the first version keeps its lines and gets an owner', async () => {
    await accepted();
    // What the first version made: its tables without the ones that came later.
    run(
      'DROP TABLE model_prices; DROP TABLE subscriptions; DROP TABLE usage_loose; DROP VIEW project_access; DROP TABLE records; DROP TABLE team_members; ALTER TABLE hand_overs DROP COLUMN outcome_by; DROP TABLE users',
      'CREATE TABLE old (team_id INTEGER NOT NULL REFERENCES teams, project_id INTEGER NOT NULL REFERENCES projects, PRIMARY KEY (team_id, project_id)) WITHOUT ROWID',
      'INSERT INTO old SELECT team_id, project_id FROM team_projects; DROP TABLE team_projects; ALTER TABLE old RENAME TO team_projects',
      'DROP TABLE roles; DROP INDEX teams_of_tenant; DROP INDEX projects_of_tenant; PRAGMA user_version = 1',
    );
    db.close();
    expect((await human('GET', '/cards/K-001/hand-overs')).data.hand_overs).toMatchObject([{ outcome: 'accepted' }]);
    await accepted('Second', 'shop', 'K-002');
    expect(rank('shop', 1)).toBe(3);
    expect(db.all('SELECT card, outcome_by FROM hand_overs ORDER BY id')).toEqual([{ card: 'K-001', outcome_by: null }, { card: 'K-002', outcome_by: 1 }]);
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
  });
});
