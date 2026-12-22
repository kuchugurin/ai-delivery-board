// What is on the board does not reach a repository others can read.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { visibilityOf } from '../server/exposure';
import type { Visibility } from '../server/exposure';
import { g, openRepo } from './git-world';

let w: Awaited<ReturnType<typeof openRepo>>;
let root: string;
let call: typeof w.call;
let acceptedCard: typeof w.acceptedCard;

beforeEach(async () => {
  w = await openRepo();
  ({ root, call, acceptedCard } = w);
});
afterEach(() => w.close());

describe('publishing sensitive data', () => {
  const PUBLIC = 'https://github.com/acme/shop.git';
  const RECORD = '```commit\nfeat: K-001 statement import\n```';
  const stage = (name: string) => {
    writeFileSync(join(root, 'repo', name), '1\n');
    g(join(root, 'repo'), 'add', '-f', name);
  };
  const git = async () => (await call('GET', '/api/tenants/repo/board')).data.git;
  const commit = async () => {
    const { index, head } = await git();
    return call('POST', '/api/tenants/repo/cards/K-001/commit', { index, head });
  };
  /** The upstream stays a local folder; the public address is what `git remote -v` shows next to it. */
  const addRemote = (url: string) => g(join(root, 'repo'), 'remote', 'add', 'mirror', url);

  it.each(['confidential', 'personal'])('%s is not committed when the repository is public or unknown', async (data_class) => {
    addRemote(PUBLIC);
    mkdirSync(join(root, 'repo', 'docs', 'pdlc', 'K-001'), { recursive: true });
    writeFileSync(join(root, 'repo', 'docs', 'pdlc', 'K-001', 'threat-model.md'), 'threats and answers '.repeat(40));
    await acceptedCard('repo', RECORD, { data_class });
    stage('a.ts');
    for (const v of ['public', 'unknown'] as const) {
      w.visibility = v;
      const r = await commit();
      expect([r.status, r.data.error.code]).toEqual([422, 'git_refused']);
      expect(r.data.error.message).toContain('K-001');
    }
    expect(g(join(root, 'repo'), 'log', '--format=%s')).toBe('init');
    w.visibility = 'private';
    expect((await commit()).status).toBe(200);
    expect(new Set(w.asked)).toEqual(new Set(['acme/shop']));
  });

  it('an ordinary board is committed to a public repository, and GitHub is not asked about it', async () => {
    addRemote(PUBLIC);
    w.visibility = 'public';
    await acceptedCard('repo', RECORD);
    stage('a.ts');
    expect((await commit()).status).toBe(200);
    expect(w.asked).toEqual([]);
  });

  it('agent logs do not go to a public repository', async () => {
    addRemote(PUBLIC);
    w.visibility = 'public';
    await acceptedCard('repo', RECORD);
    g(join(root, 'repo'), 'add', 'board/activity.jsonl');
    const r = await commit();
    expect([r.status, r.data.error.message]).toEqual([422, expect.stringContaining('board/activity.jsonl')]);
  });

  it('push sees a card in an earlier commit even if it is no longer on the board', async () => {
    const repo = join(root, 'repo');
    await call('POST', '/api/tenants/repo/cards', { card: { title: 'John Smith', data_class: 'personal' } });
    g(repo, 'add', 'board/tasks.json');
    g(repo, 'commit', '-m', 'board');
    await call('DELETE', '/api/tenants/repo/cards/K-001');
    g(repo, 'add', 'board/tasks.json');
    g(repo, 'commit', '-m', 'clean');
    addRemote(PUBLIC);
    w.visibility = 'public';
    const r = await call('POST', '/api/tenants/repo/push', { head: (await git()).head });
    expect([r.status, r.data.error?.message]).toEqual([422, expect.stringContaining('K-001')]);
    expect(g(w.base, '--git-dir=remote.git', 'log', '--format=%s', 'main')).toBe('init');
  });

  it('push sees a card in a merged branch that added it and took it back', async () => {
    const repo = join(root, 'repo');
    await call('POST', '/api/tenants/repo/cards', { card: { title: 'Ordinary' } });
    g(repo, 'add', 'board/tasks.json');
    g(repo, 'commit', '-m', 'board');
    g(repo, 'push');
    const published = readFileSync(join(repo, 'board', 'tasks.json'), 'utf8');
    g(repo, 'checkout', '-q', '-b', 'side');
    await call('POST', '/api/tenants/repo/cards', { card: { title: 'John Smith', data_class: 'personal' } });
    g(repo, 'commit', '-qam', 'add');
    writeFileSync(join(repo, 'board', 'tasks.json'), published);
    g(repo, 'commit', '-qam', 'take back');
    g(repo, 'checkout', '-q', 'main');
    writeFileSync(join(repo, 'a.ts'), '1\n');
    g(repo, 'add', 'a.ts');
    g(repo, 'commit', '-qm', 'a');
    g(repo, 'merge', '-q', '--no-edit', 'side');
    addRemote(PUBLIC);
    w.visibility = 'public';
    const r = await call('POST', '/api/tenants/repo/push', { head: (await git()).head });
    expect([r.status, r.data.error?.message]).toEqual([422, expect.stringContaining('K-002')]);
  });

  it('a commit that removes an agent log from the repository can be pushed', async () => {
    const repo = join(root, 'repo');
    await call('POST', '/api/tenants/repo/cards', { card: { title: 'Ordinary' } });
    g(repo, 'add', 'board');
    g(repo, 'commit', '-qm', 'with the log');
    g(repo, 'push');
    g(repo, 'rm', '-q', '--cached', 'board/activity.jsonl');
    g(repo, 'commit', '-qm', 'without the log');
    addRemote(PUBLIC);
    w.visibility = 'public';
    expect((await call('POST', '/api/tenants/repo/push', { head: (await git()).head })).status).toBe(200);
  });

  it('another host is unknown until its owner says "private"; that does not override the answer "public"', async () => {
    const ask = (v: Visibility) => () => Promise.resolve(v);
    expect(await visibilityOf(['git@gitlab.example:a/b.git'], null, ask('private'))).toBe('unknown');
    expect(await visibilityOf(['git@gitlab.example:a/b.git'], 'private', ask('private'))).toBe('private');
    expect(await visibilityOf(['git@github.com:a/b.git'], 'private', ask('public'))).toBe('public');
    expect(await visibilityOf([], null, ask('public'))).toBe('private');
    expect(await visibilityOf(['C:/repos/b.git', '/srv/b.git'], null, ask('public'), 'win32')).toBe('private');
  });

  it.each([
    ['github.com:acme/shop.git', 'public'],
    ['ssh://github.com/acme/shop', 'public'],
    ['GitHub.com:acme/shop', 'public'],
    ['my-alias:acme/shop.git', 'unknown'],
    ['ext::ssh host shop', 'unknown'],
    ['//server/share/shop.git', 'unknown'],
    ['file://server/share/shop.git', 'unknown'],
    ['file:///srv/shop.git', 'private'],
    ['../shop.git', 'private'],
    ['./a:b/shop.git', 'private'],
  ])('%s is %s: an address of another machine is not a folder on this disk', async (url, expected) => {
    for (const platform of ['linux', 'win32'] as const) expect(await visibilityOf([url], null, () => Promise.resolve('public'), platform)).toBe(expected);
  });

  it('what an agent stages while GitHub is being asked is not committed', async () => {
    addRemote(PUBLIC);
    mkdirSync(join(root, 'repo', 'docs', 'pdlc', 'K-001'), { recursive: true });
    writeFileSync(join(root, 'repo', 'docs', 'pdlc', 'K-001', 'threat-model.md'), 'threats and answers '.repeat(40));
    await acceptedCard('repo', RECORD, { data_class: 'personal' });
    stage('a.ts');
    w.visibility = 'private';
    w.during = () => stage('board/activity.jsonl');
    const r = await commit();
    expect([r.status, r.data.error?.code]).toEqual([409, 'git_changed']);
    expect(g(join(root, 'repo'), 'log', '--format=%s')).toBe('init');
  });

  it('a push ends at the commit that was checked', async () => {
    const repo = join(root, 'repo');
    await call('POST', '/api/tenants/repo/cards', { card: { title: 'John Smith', data_class: 'personal' } });
    g(repo, 'add', 'board/tasks.json');
    g(repo, 'commit', '-qm', 'board');
    addRemote(PUBLIC);
    const { head } = await git();
    w.during = () => {
      stage('late.ts');
      g(repo, 'commit', '-qm', 'late');
      w.during = () => {};
    };
    expect((await call('POST', '/api/tenants/repo/push', { head })).status).toBe(200);
    expect(g(w.base, '--git-dir=remote.git', 'log', '--format=%s', 'main')).toBe('board\ninit');
    expect((await git()).ahead.map((c: { subject: string }) => c.subject)).toEqual(['late']);
  });

  it('a sensitive card is seen when git ignores the board: by its message and by its documents', async () => {
    const repo = join(root, 'repo');
    writeFileSync(join(repo, '.git', 'info', 'exclude'), 'board/\n');
    addRemote(PUBLIC);
    w.visibility = 'public';
    mkdirSync(join(repo, 'docs', 'pdlc', 'K-001'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'pdlc', 'K-001', 'threat-model.md'), 'threats and answers '.repeat(40));
    await acceptedCard('repo', RECORD, { data_class: 'personal' });
    stage('a.ts');
    expect((await commit()).data.error?.message).toContain('K-001');
    // The same from a terminal, and then a push from the board.
    g(repo, 'commit', '-qm', 'feat: K-001 statement import');
    expect((await call('POST', '/api/tenants/repo/push', { head: (await git()).head })).data.error?.message).toContain('K-001');
    g(repo, 'reset', '-q', '--hard', 'HEAD~1');
    stage('docs/pdlc/K-001/threat-model.md');
    g(repo, 'commit', '-qm', 'docs');
    expect((await call('POST', '/api/tenants/repo/push', { head: (await git()).head })).data.error?.message).toContain('K-001');
    expect(g(w.base, '--git-dir=remote.git', 'log', '--format=%s', 'main')).toBe('init');
  });

  it('a hook that refuses leaves the board as it was in the index', async () => {
    const repo = join(root, 'repo');
    await acceptedCard('repo', RECORD);
    stage('a.ts');
    writeFileSync(join(repo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "tests are red" >&2\nexit 1\n', { mode: 0o755 });
    const r = await commit();
    expect([r.status, r.data.error?.message]).toEqual([422, expect.stringContaining('tests are red')]);
    expect(g(repo, 'diff', '--cached', '--name-only')).toBe('a.ts');
  });
});
