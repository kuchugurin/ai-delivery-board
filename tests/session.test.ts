// Signing in, and everything the server records about who did what, over real HTTP.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import type { Sessions } from '../server/session';
import { Store } from '../server/store';
import { asHuman, http, signedIn } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;
let codes: string[];
let sessions: Sessions;
let clock: number;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-session-'));
  mkdirSync(join(root, 'shop'));
  clock = Date.now();
  ({ sessions, codes, token } = signedIn(() => clock));
  server = createServer(createApiHandler(new Store(root), { projectList: join(root, 'list.json'), sessions }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

const S = '/api/tenants/shop';
const origin = () => ({ Origin: `http://127.0.0.1:${port}` });
const agent = (method: string, path: string, body?: unknown, headers = {}) => http(port, method, path, body, headers);
const human = (method: string, path: string, body?: unknown) => http(port, method, path, body, asHuman(port, token));
const activity = async () => (await agent('GET', `${S}/activity`)).data.activity;

describe('who is a human', () => {
  it('a forged Origin is refused, and the board is untouched', async () => {
    await agent('POST', `${S}/cards`, { card: { title: 'x', criteria: ['ok'] } });
    const before = readFileSync(join(root, 'shop', 'board', 'tasks.json'), 'utf8');
    for (const [m, p, b] of [['POST', `${S}/push`, { head: 'x' }], ['POST', `${S}/cards/K-001/move`, { stage: 'discovery' }], ['DELETE', `${S}/cards/K-001`, undefined]] as const) {
      const r = await agent(m, p, b, origin());
      expect([r.status, r.data.error.code], p).toEqual([401, 'sign_in_required']);
      expect((await agent(m, p, b, { ...origin(), 'X-Kanban-Session': 'guess' })).status).toBe(401);
    }
    expect(readFileSync(join(root, 'shop', 'board', 'tasks.json'), 'utf8')).toBe(before);
  });

  it('a stolen token without the page Origin is still an agent', async () => {
    await agent('POST', `${S}/cards`, { card: { title: 'x' } });
    expect((await agent('DELETE', `${S}/cards/K-001`, undefined, { 'X-Kanban-Session': token })).data.error.code).toBe('human_only');
  });

  it('the code works once, in any case and with or without the dash', async () => {
    const code = (codes.at(-1) as string).replace('-', ' ').toLowerCase();
    const r = await agent('POST', '/api/session', { code }, origin());
    expect([r.status, r.data.signed_in]).toEqual([200, true]);
    const headers = { ...origin(), 'X-Kanban-Session': r.data.token };
    expect((await agent('GET', '/api/session', undefined, headers)).data).toEqual({ signed_in: true });
    expect((await agent('POST', '/api/session', { code }, origin())).status).toBe(401);
    await agent('DELETE', '/api/session', undefined, headers);
    expect((await agent('GET', '/api/session', undefined, headers)).data).toEqual({ signed_in: false });
  });

  it('five wrong codes: a new code, a minute of silence, then the new code works', async () => {
    const old = codes.at(-1);
    for (let i = 0; i < 5; i++) expect((await agent('POST', '/api/session', { code: 'WRONG' }, origin())).status).toBe(401);
    expect(codes.at(-1)).not.toBe(old);
    expect((await agent('POST', '/api/session', { code: codes.at(-1) }, origin())).status).toBe(429);
    clock += 61_000;
    expect((await agent('POST', '/api/session', { code: old }, origin())).status).toBe(401);
    expect((await agent('POST', '/api/session', { code: codes.at(-1) }, origin())).status).toBe(200);
  });

  it('a session ends after a week; a script and another site cannot sign in', async () => {
    expect(sessions.valid(token)).toBe(true);
    clock += 8 * 24 * 3600 * 1000;
    expect(sessions.valid(token)).toBe(false);
    expect((await agent('POST', '/api/session', { code: codes.at(-1) })).status).toBe(403);
    expect((await agent('POST', '/api/session', { code: codes.at(-1) }, { Origin: 'http://127.0.0.1:9999' })).status).toBe(403);
  });
});

describe('a browser sees nothing before the sign-in', () => {
  const site = { 'Sec-Fetch-Site': 'same-origin' };
  const chrome = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0' };
  const READS = ['/api/tenants', '/api/economics', '/api/config', `${S}/board`, `${S}/activity`, `${S}/journal`, `${S}/economics`, `${S}/pulls`];

  it('every read is refused, however the browser shows itself, and nothing about the projects is in the answer', async () => {
    await agent('POST', `${S}/cards`, { card: { title: 'Top secret' } });
    for (const path of READS) {
      for (const h of [site, chrome, origin(), { ...site, 'X-Kanban-Session': 'guess' }]) {
        const r = await agent('GET', path, undefined, h);
        expect([r.status, r.data.error?.code], `${path} ${JSON.stringify(h)}`).toEqual([401, 'sign_in_required']);
        expect(JSON.stringify(r.data)).not.toMatch(/shop|secret/);
      }
      expect((await agent('GET', path, undefined, { ...site, ...chrome, 'X-Kanban-Session': token })).status, path).toBe(200);
    }
  });

  it('an agent reads without a sign-in, from Windows PowerShell too', async () => {
    for (const h of [{}, { 'User-Agent': 'curl/8.9' }, { 'User-Agent': 'Mozilla/5.0 (Windows NT; Windows NT 10.0; ru-RU) WindowsPowerShell/5.1.26100.1' }]) {
      expect((await agent('GET', `${S}/board`, undefined, h)).status).toBe(200);
    }
  });

  it('a tab with a project file is let in by a cookie that opens files only and ends with the session', async () => {
    writeFileSync(join(root, 'shop', 'notes.md'), 'hello');
    const file = `${S}/file?path=notes.md`;
    const closed = await agent('GET', file, undefined, site);
    expect([closed.status, closed.headers['content-type']]).toEqual([401, 'text/plain; charset=utf-8']);
    const r = await agent('POST', '/api/session', { code: codes.at(-1) }, origin());
    const set = String(r.headers['set-cookie']);
    expect(set).toMatch(/HttpOnly; SameSite=Strict/);
    expect(set).not.toContain(r.data.token);
    const cookie = { ...site, Cookie: `other=1; ${set.split(';')[0]}` };
    expect(await agent('GET', file, undefined, cookie)).toMatchObject({ status: 200, data: 'hello' });
    expect((await agent('GET', `${S}/board`, undefined, cookie)).status).toBe(401);
    expect((await agent('POST', `${S}/cards`, { card: { title: 'x' } }, { ...cookie, ...origin() })).status).toBe(401);
    await agent('DELETE', '/api/session', undefined, { ...origin(), 'X-Kanban-Session': r.data.token });
    expect((await agent('GET', file, undefined, cookie)).status).toBe(401);
  });
});

describe('the activity log', () => {
  it('records everyone, with refusals, without card texts', async () => {
    const me = { 'X-Agent-Name': 'claude-code', 'X-Agent-Model': 'claude-opus-5-5', 'X-Agent-Session': 'abc\t<b>' };
    await agent('POST', `${S}/cards`, { card: { title: 'Top secret', criteria: ['ok'] } }, me);
    await agent('PATCH', `${S}/cards/K-001`, { patch: { state: 'hidden words', stage: 'verify' } }, me);
    await agent('POST', `${S}/cards/K-001/move`, { stage: 'release' }, me);
    await human('PATCH', `${S}/cards/K-001`, { patch: { criteria: [{ text: 'ok', done: true }] } });
    await human('POST', `${S}/cards/K-001/move`, { stage: 'release' });
    await agent('POST', `${S}/push`, { head: 'x' }, me);
    const { entries, total, broken_at } = await activity();
    expect([total, broken_at]).toEqual([6, null]);
    expect(entries.reverse().map((e: Record<string, unknown>) => [e.actor, e.action, e.from, e.to, e.fields, e.refused])).toEqual([
      ['agent', 'create', null, 'inbox', [], null],
      ['agent', 'update', 'inbox', 'verify', ['state'], null],
      ['agent', 'move', null, null, [], 'human_only'],
      ['human', 'update', 'verify', 'verify', ['criteria'], null],
      ['human', 'move', 'verify', 'release', [], null],
      ['agent', 'push', null, null, [], 'human_only'],
    ]);
    expect(entries[0].agent).toEqual({ name: 'claude-code', model: 'claude-opus-5-5', session: 'abcb' });
    expect(entries[3].agent).toBeNull();
    const raw = readFileSync(join(root, 'shop', 'board', 'activity.jsonl'), 'utf8');
    expect(raw).not.toMatch(/Top secret|hidden words/);
  });

  it('shows where a line was edited, removed or torn, and goes on writing', async () => {
    for (let i = 0; i < 4; i++) await agent('POST', `${S}/cards`, { card: { title: 'x' } });
    const path = join(root, 'shop', 'board', 'activity.jsonl');
    const good = readFileSync(path, 'utf8');
    writeFileSync(path, good.replace('"n":2,"at":"2', '"n":2,"at":"3'));
    expect((await activity()).broken_at).toBe(2);
    writeFileSync(path, good.split('\n').filter((_, i) => i !== 1).join('\n'));
    expect((await activity()).broken_at).toBe(2);
    writeFileSync(path, good);
    appendFileSync(path, '{"n":5,"torn\n');
    await agent('POST', `${S}/cards`, { card: { title: 'x' } });
    expect(await activity()).toMatchObject({ total: 6, broken_at: 5 });
  });

  it('says who sent a card to the trash, also when that was long ago', async () => {
    await agent('POST', `${S}/cards`, { card: { title: 'x' } });
    await agent('POST', `${S}/cards`, { card: { title: 'y' } });
    await agent('POST', `${S}/cards/K-001/shelve`, { shelf: 'trash' }, { 'X-Agent-Name': 'refused' });
    await agent('POST', `${S}/cards/K-001/shelve`, { shelf: 'trash', reason: 'not now' }, { 'X-Agent-Name': 'codex' });
    await human('POST', `${S}/cards/K-002/shelve`, { shelf: 'trash', reason: 'no' });
    const path = join(root, 'shop', 'board', 'activity.jsonl');
    appendFileSync(path, `${JSON.stringify({ n: 6, action: 'update', card: 'K-009', refused: null, hash: 'x' })}\n`.repeat(600));
    const { entries, shelved } = await activity();
    expect(entries.some((e: { action: string }) => e.action === 'shelve')).toBe(false);
    expect([shelved['K-001'].agent.name, shelved['K-001'].actor, shelved['K-002'].actor, shelved['K-002'].agent]).toEqual(['codex', 'agent', 'human', null]);
  });

  it('a refusal does not create board/ in a project without one', async () => {
    await agent('DELETE', `${S}/cards/K-001`);
    await agent('POST', `${S}/push`, { head: 'x' });
    expect(existsSync(join(root, 'shop', 'board'))).toBe(false);
  });
});

describe('artifacts on disk', () => {
  const file = (name: string) => join(root, 'shop', 'docs', 'pdlc', 'K-001', name);

  it('templates are drafts; a written file opens the gate; an existing file is not overwritten', async () => {
    await agent('POST', `${S}/cards`, { card: { title: 'x', track: 'full', criteria: ['ok'] } });
    const build = () => agent('POST', `${S}/cards/K-001/move`, { stage: 'build' });
    expect((await build()).data.error.code).toBe('artifacts_required');
    const made = await agent('POST', `${S}/cards/K-001/artifacts`, {});
    expect(made.data.created).toEqual(['design.md', 'threat-model.md', 'verification.md', 'review.md']);
    expect(made.data.meta.artifacts['K-001'].map((a: { state: string }) => a.state)).toEqual(['draft', 'draft', 'draft', 'draft']);
    expect(readFileSync(file('design.md'), 'utf8')).toContain('# K-001: design');
    expect((await build()).status).toBe(422);
    for (const f of ['design.md', 'threat-model.md']) writeFileSync(file(f), 'A real decision with its reasons. '.repeat(12));
    expect((await agent('POST', `${S}/cards/K-001/artifacts`, {})).data.created).toEqual([]);
    expect(readFileSync(file('design.md'), 'utf8')).toContain('A real decision');
    expect((await build()).status).toBe(200);
  });

  it('messages and templates follow the language of the request', async () => {
    await agent('POST', `${S}/cards`, { card: { title: 'x', track: 'full' } });
    const say = async (l: string) => (await agent('POST', `${S}/cards/K-001/move`, { stage: 'build' }, { 'Accept-Language': l })).data.error.message;
    expect(await Promise.all([say('ru-RU,ru;q=0.9'), say('en'), say('de')])).toEqual([
      expect.stringContaining('Без критериев'),
      expect.stringContaining('without acceptance criteria'),
      expect.stringContaining('without acceptance criteria'),
    ]);
    await agent('POST', `${S}/cards/K-001/artifacts`, {}, { 'Accept-Language': 'ru' });
    expect(readFileSync(file('threat-model.md'), 'utf8')).toContain('модель угроз');
  });
});
