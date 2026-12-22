// Commit and push from the board, on a real git in a temporary folder. The requests ask for Russian, so the messages are
// Russian; the commit message in the first test is Cyrillic to check that UTF-8 survives the way through git.
import { createServer, request } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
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

describe('commit from the board', () => {
  it('ready once the agent has staged the files and written the message; the commit takes the board along', async () => {
    const repo = join(root, 'repo');
    let r = await acceptedCard('repo', '**What it is.** Import\n\n```commit\nfeat: K-001 импорт выписки\n```');
    expect(r.data.git.cards['K-001'].kind).toBe('none'); // the index is empty
    writeFileSync(join(repo, 'import.ts'), 'export {}\n');
    g(repo, 'add', 'import.ts');
    r = await call('GET', '/api/tenants/repo/board');
    const view = r.data.git.cards['K-001'];
    expect(view).toEqual({ kind: 'ready', subject: 'feat: K-001 импорт выписки', files: ['import.ts', 'board/tasks.json'] });

    // An agent cannot commit.
    const agent = await call('POST', '/api/tenants/repo/cards/K-001/commit', { index: r.data.git.index, head: r.data.git.head }, false);
    expect([agent.status, agent.data.error.code]).toEqual([403, 'human_only']);
    // A stale fingerprint: nothing is done.
    const stale = await call('POST', '/api/tenants/repo/cards/K-001/commit', { index: 'deadbeef0000', head: r.data.git.head });
    expect([stale.status, stale.data.error.code]).toEqual([409, 'git_changed']);

    const done = await call('POST', '/api/tenants/repo/cards/K-001/commit', { index: r.data.git.index, head: r.data.git.head });
    expect(done.status).toBe(200);
    expect(done.data.said).toMatch(/^Закоммичено: [0-9a-f]+ - K-001 \(Statement import\)\.$/);
    expect(g(repo, 'log', '-1', '--format=%s')).toBe('feat: K-001 импорт выписки');
    expect(g(repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual(['board/tasks.json', 'import.ts']);
    expect(g(repo, 'status', '--porcelain')).toBe('?? board/activity.jsonl'); // the activity log is never committed by the board
    expect(done.data.git.cards['K-001']).toMatchObject({ kind: 'done', pushed: false });
    expect(done.data.git.ahead.map((c: { card: string; title: string }) => [c.card, c.title])).toEqual([['K-001', 'Statement import']]);

    // Push: refused to an agent, allowed to a human; after it the commit is "on GitHub".
    expect((await call('POST', '/api/tenants/repo/push', { head: done.data.git.head }, false)).status).toBe(403);
    const pushed = await call('POST', '/api/tenants/repo/push', { head: done.data.git.head });
    expect(pushed.status).toBe(200);
    expect(pushed.data.said).toBe('Отправлено на GitHub: 1 коммит, ветка main.');
    expect(pushed.data.git.ahead).toEqual([]);
    expect(pushed.data.git.cards['K-001'].pushed).toBe(true);
    expect(g(w.base, '--git-dir=remote.git', 'log', '-1', '--format=%s', 'main')).toBe('feat: K-001 импорт выписки');
  });

  it('a commit of another card or of one not accepted is refused in words', async () => {
    const repo = join(root, 'repo');
    await acceptedCard('repo', '```commit\nfeat: K-002 another one\n```');
    writeFileSync(join(repo, 'a.ts'), '1\n');
    g(repo, 'add', 'a.ts');
    const r = await call('GET', '/api/tenants/repo/board');
    expect(r.data.git.cards['K-001'].reason).toContain('не называет карточку');
    await call('POST', '/api/tenants/repo/cards/K-001/move', { stage: 'verify' });
    const fresh = await call('GET', '/api/tenants/repo/board');
    const refused = await call('POST', '/api/tenants/repo/cards/K-001/commit', { index: fresh.data.git.index, head: fresh.data.git.head });
    expect([refused.status, refused.data.error.message]).toEqual([422, expect.stringContaining('только у принятой')]);
  });

  it('a project without git, or inside another repository, has no commit from the board', async () => {
    const plain = await call('POST', '/api/tenants/plain/cards', { card: { title: 'x' } });
    expect(plain.data.git.problem).toContain('не в git');
    mkdirSync(join(root, 'repo', 'nested'));
    const nested = new Store(join(root, 'repo'));
    const srv = createServer(createApiHandler(nested));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const p = (srv.address() as { port: number }).port;
    const body = await new Promise<{ git: { problem: string } }>((resolve) => {
      request({ host: '127.0.0.1', port: p, path: '/api/tenants/nested/board', headers: { Host: `127.0.0.1:${p}`, 'Accept-Language': 'ru' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      }).end();
    });
    await new Promise<void>((r) => srv.close(() => r()));
    expect(body.git.problem).toContain('не корень своего репозитория');
  });
});

describe('the journal over HTTP', () => {
  it('a move from the page goes to the journal, a move by an agent does not; the agent acknowledges what it has used', async () => {
    await call('POST', '/api/tenants/plain/cards', { card: { title: 'x', criteria: ['ok'] } }, false);
    await call('POST', '/api/tenants/plain/cards/K-001/move', { stage: 'discovery' }, false);
    expect((await call('GET', '/api/tenants/plain/journal')).data.journal).toEqual([]);
    await call('POST', '/api/tenants/plain/cards/K-001/move', { stage: 'design' }, true);
    const j = (await call('GET', '/api/tenants/plain/journal')).data.journal;
    expect(j.map((e: { id: string; from: string; to: string }) => [e.id, e.from, e.to])).toEqual([['J-1', 'discovery', 'design']]);
    const ack = await call('POST', '/api/tenants/plain/journal/ack', { ids: ['J-1'] }, false);
    expect([ack.status, ack.data.journal, ack.data.acknowledged]).toEqual([200, [], 1]);
  });

  it('to the archive and back over HTTP', async () => {
    await call('POST', '/api/tenants/plain/cards', { card: { title: 'x', criteria: [{ text: 'ok', done: true }] } });
    for (const stage of ['verify', 'release', 'retro']) await call('POST', '/api/tenants/plain/cards/K-001/move', { stage });
    let r = await call('POST', '/api/tenants/plain/cards/K-001/shelve', { shelf: 'archive' });
    expect([r.status, r.data.board.archive.length, r.data.board.cards.length]).toEqual([200, 1, 0]);
    r = await call('POST', '/api/tenants/plain/cards/K-001/restore', {});
    expect([r.status, r.data.card.stage]).toEqual([200, 'retro']);
  });
});
