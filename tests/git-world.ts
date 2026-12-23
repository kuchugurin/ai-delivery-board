// A repository, its bare "GitHub" next to it, a project without git, and the board API in front of them.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, vi } from 'vitest';
import { createApiHandler } from '../server/api';
import { BoardDb } from '../server/db';
import type { Visibility } from '../server/exposure';
import { Store } from '../server/store';
import { asHuman, http, signedIn } from './helpers';

export const g = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// Starting git is slow on Windows and slower on a busy machine: these limits are for real processes, not for our code.
vi.setConfig({ testTimeout: 40_000, hookTimeout: 40_000 });

/** Built once per test file, then copied: ten git processes before every test were most of the running time. */
let template: string | undefined;
function buildTemplate(): string {
  const base = mkdtempSync(join(tmpdir(), 'kanban-git-template-'));
  const repo = join(base, 'projects', 'repo');
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(base, 'projects', 'plain'));
  g(base, 'init', '--bare', '-b', 'main', 'remote.git');
  g(repo, 'init', '-b', 'main');
  appendFileSync(join(repo, '.git', 'config'), '[user]\n\tname = Test\n\temail = test@example.invalid\n[commit]\n\tgpgsign = false\n');
  writeFileSync(join(repo, 'README.md'), 'repo\n');
  g(repo, 'add', 'README.md');
  g(repo, 'commit', '-m', 'init');
  // Relative, so that a copy pushes to its own copy of the remote.
  g(repo, 'remote', 'add', 'origin', '../../remote.git');
  g(repo, 'push', '-u', 'origin', 'main');
  return base;
}
afterAll(() => {
  if (template !== undefined) rmSync(template, { recursive: true, force: true });
  template = undefined;
});

export async function openRepo() {
  template ??= buildTemplate();
  const base = mkdtempSync(join(tmpdir(), 'kanban-git-'));
  cpSync(template, base, { recursive: true });
  const root = join(base, 'projects');
  const repo = join(root, 'repo');
  const { sessions, token } = signedIn();
  /** `during` runs while GitHub is being asked: what an agent does in those seconds. */
  const world = { base, root, repo, visibility: 'private' as Visibility, asked: [] as string[], during: () => {} };
  const visibility = (name: string) => {
    world.asked.push(name);
    world.during();
    return Promise.resolve(world.visibility);
  };
  // On disk, as on a real board: the message of a commit is in the text of an accepted card, and that text is in the database.
  const db = new BoardDb(join(base, 'data', 'board.db'));
  const server: Server = createServer(createApiHandler(new Store(root, db), { sessions, visibility }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const call = (method: string, path: string, body?: unknown, human = true) =>
    http(port, method, path, body, { 'Accept-Language': 'ru', ...(human ? asHuman(port, token) : {}) });
  /** K-001, checked and accepted by a human. */
  const acceptedCard = async (tenant: string, record: string, extra: Record<string, unknown> = {}) => {
    await call('POST', `/api/tenants/${tenant}/cards`, { card: { title: 'Statement import', criteria: [{ text: 'it loads', done: true }], record, ...extra } });
    await call('POST', `/api/tenants/${tenant}/cards/K-001/move`, { stage: 'verify' });
    return call('POST', `/api/tenants/${tenant}/cards/K-001/move`, { stage: 'release' });
  };
  const close = async () => {
    await new Promise<void>((r) => server.close(() => r()));
    db.close();
    rmSync(base, { recursive: true, force: true });
  };
  return Object.assign(world, { call, acceptedCard, close });
}
