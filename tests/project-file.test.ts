// A project file by a link from a record: a refusal for every threat in the model, and serving what is allowed, by the real
// HTTP server of the board on a temporary projects folder. The requests ask for Russian, so the refusals are in Russian.
import { execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import type { Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { MAX_PROJECT_FILE, projectFile } from '../server/project-file';
import { Store } from '../server/store';

let root: string;
let outside: string;
let server: Server;
let port: number;
let junction = false;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-files-'));
  outside = mkdtempSync(join(tmpdir(), 'kanban-outside-'));
  const p = join(root, 'alpha');
  for (const d of ['docs', 'tmp/sketch', '.github/workflows', '.git', 'db/backup', 'db/files/t1', '_private', 'big']) mkdirSync(join(p, d), { recursive: true });
  writeFileSync(join(p, 'docs', 'a.md'), '# Заголовок\n');
  writeFileSync(join(p, 'tmp/sketch', 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(p, 'tmp/sketch', 'page.html'), '<script>alert(1)</script>');
  writeFileSync(join(p, 'tmp/sketch', 'book.xlsx'), 'xlsx');
  writeFileSync(join(p, '.github/workflows', 'ci.yml'), 'on: push\n');
  writeFileSync(join(p, '.env'), 'SECRET=1');
  writeFileSync(join(p, '.git', 'config'), '[core]');
  writeFileSync(join(p, 'db/backup', 'base.dump'), 'dump');
  writeFileSync(join(p, 'db/files/t1', 'doc.pdf'), '%PDF');
  writeFileSync(join(p, '_private', 'session.jsonl'), '{}');
  writeFileSync(join(p, 'docs', 'server.key'), 'key');
  writeFileSync(join(p, 'docs', 'credentials.json'), '{}');
  writeFileSync(join(p, 'big', 'huge.txt'), Buffer.alloc(MAX_PROJECT_FILE + 1, 0x61));
  writeFileSync(join(outside, 'note.md'), 'someone else');
  // A link that leads outside: Windows may not allow creating one without administrator rights, and then the check is skipped.
  try {
    symlinkSync(outside, join(p, 'docs', 'escape'), 'junction');
    junction = true;
  } catch {
    junction = false;
    /* no rights: the link check below takes this into account */
  }
  server = createServer(createApiHandler(new Store(root)));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

interface Raw {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function get(path: string, method = 'GET', host = `127.0.0.1:${port}`): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { Host: host, 'Accept-Language': 'ru' } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

const file = (rel: string, project = 'alpha') => `/api/tenants/${encodeURIComponent(project)}/file?path=${encodeURIComponent(rel)}`;

describe('a project file by a link from a record', () => {
  it('text opens as text and an image as an image; scripts do not run, and another site cannot embed the file', async () => {
    // The Cyrillic heading checks that UTF-8 is served as it is.
    const md = await get(file('docs/a.md'));
    expect(md.status).toBe(200);
    expect(md.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(md.body).toBe('# Заголовок\n');
    expect(md.headers['content-security-policy']).toContain('sandbox');
    expect(md.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(md.headers['x-content-type-options']).toBe('nosniff');

    expect((await get(file('tmp/sketch/shot.png'))).headers['content-type']).toBe('image/png');
    // HTML does not become a page at the board's address: it is text.
    expect((await get(file('tmp/sketch/page.html'))).headers['content-type']).toBe('text/plain; charset=utf-8');
    // An Excel workbook and the like are downloaded, not shown.
    expect((await get(file('tmp/sketch/book.xlsx'))).headers['content-disposition']).toMatch(/^attachment;/);
    // The GitHub workflows folder is hidden but opens: it holds no secrets, and records link to it.
    expect((await get(file('.github/workflows/ci.yml'))).status).toBe(200);
    // A backslash in the path leads to the same place.
    expect((await get(file('docs\\a.md'))).status).toBe(200);
  });

  it('leaving the project folder is refused in words: .., an absolute path, a link that leads outside', async () => {
    for (const rel of ['../outside.md', 'docs/../../x.md', '/etc/passwd', 'C:/Windows/win.ini', 'C:\\Windows\\win.ini']) {
      const r = await get(file(rel));
      expect(r.status, rel).toBe(403);
      expect(r.headers['content-type'], rel).toBe('text/plain; charset=utf-8');
    }
    const escape = await get(file('docs/escape/note.md'));
    expect(escape.body).not.toContain('someone else');
    // With the link created, the refusal is about leaving the folder; without it (no rights) there is simply no file.
    if (junction) {
      expect(escape.status).toBe(403);
      expect(escape.body).toBe('Файл ведёт за пределы папки проекта - не открывается.');
    } else expect(escape.status).toBe(404);
  });

  it('secrets and personal data are refused: .env, .git, keys, transcripts, database copies, uploaded files', async () => {
    for (const rel of ['.env', '.git/config', 'docs/server.key', 'docs/credentials.json', '_private/session.jsonl', 'db/backup/base.dump', 'db/files/t1/doc.pdf', 'DB/Backup/base.dump']) {
      const r = await get(file(rel));
      expect(r.status, rel).toBe(403);
      expect(r.body, rel).not.toMatch(/SECRET|dump|\[core\]|%PDF|key/);
    }
  });

  it('secrets under ordinary names are refused too; ordinary files that look like them open', async () => {
    mkdirSync(join(root, 'alpha', 'config'), { recursive: true });
    mkdirSync(join(root, 'alpha', 'board'), { recursive: true });
    const put = (rel: string, text: string) => writeFileSync(join(root, 'alpha', rel), text);
    const closed = ['config/prod.env', 'config/prod.env.local', 'config/env.production', 'config/db-secret.yaml', 'config/service-account-x.json', 'config/main.tfstate', 'config/vpn.ovpn', 'board/usage.json', 'board/activity.jsonl'];
    for (const rel of closed) put(rel, 'SECRET=1');
    put('config/notes.md', 'x\n-----BEGIN RSA PRIVATE' + ' KEY-----\nabc');
    for (const rel of [...closed, 'config/notes.md']) {
      const r = await get(file(rel));
      expect(r.status, rel).toBe(403);
      expect(r.body, rel).not.toContain('SECRET=1');
    }
    for (const rel of ['config/vite-env.d.ts', 'config/environment.ts', 'config/password-reset.md', 'config/tokens.json']) {
      put(rel, 'ok');
      expect((await get(file(rel))).status, rel).toBe(200);
    }
  });

  it('the settings of the board and the archive of disconnected projects do not open, though its folder may be a project', () => {
    for (const path of ['config/sign-in.json', 'config/economics.json', 'config/PROJECTS.json', 'archive/shop/2026-12-22_10-00-00/activity.jsonl']) {
      expect(() => projectFile(process.cwd(), path), path).toThrow(expect.objectContaining({ code: 'file_denied' }));
    }
    expect(projectFile(process.cwd(), 'config/economics.example.json').body.length).toBeGreaterThan(0);
  });

  it('what was looked through is what is sent, though the file is replaced meanwhile', () => {
    const f = projectFile(join(root, 'alpha'), 'docs/a.md');
    writeFileSync(join(root, 'alpha', 'docs', 'a.md'), 'x\n-----BEGIN RSA PRIVATE' + ' KEY-----\nabc');
    expect(f.body.toString('utf8')).toBe('# Заголовок\n');
  });

  it.skipIf(process.platform === 'win32')('a named pipe is refused at once and does not hold the server', async () => {
    execFileSync('mkfifo', [join(root, 'alpha', 'docs', 'pipe.md')]);
    expect((await get(file('docs/pipe.md'))).status).toBe(400);
  });

  it('no file, a folder, too large, an empty path, an unknown project: refused in words', async () => {
    expect((await get(file('docs/none.md'))).status).toBe(404);
    expect((await get(file('docs/a.md', 'nope'))).status).toBe(404);
    expect((await get(file('docs/../docs'))).status).toBe(403);
    expect((await get(file('docs'))).status).toBe(400);
    expect((await get(file('big/huge.txt'))).status).toBe(413);
    const empty = await get('/api/tenants/alpha/file');
    expect(empty.status).toBe(400);
    expect(empty.body).toBe('Не назван путь к файлу.');
  });

  it('read only, and only from 127.0.0.1', async () => {
    expect((await get(file('docs/a.md'), 'POST')).status).toBe(405);
    expect((await get(file('docs/a.md'), 'GET', 'evil.example:80')).status).toBe(403);
  });
});

describe.runIf(process.platform === 'win32')('names that only Windows has', () => {
  const refusal = (path: string) => {
    try {
      projectFile(join(root, 'alpha'), path);
      return 'opened';
    } catch (e) {
      return (e as { code?: string }).code;
    }
  };

  it('a short name is the same file and is closed the same way', (ctx) => {
    // The disk may be set up without short names; then there is nothing to get around with.
    const names = execFileSync('cmd', ['/d', '/c', 'dir', '/x', '/a', join(root, 'alpha')], { encoding: 'latin1' });
    const short = names.split(/\r?\n/).find((l) => l.trim().endsWith(' .env'))?.trim().split(/\s+/).at(-2);
    if (!short?.includes('~')) return ctx.skip();
    expect(refusal(short)).toBe('file_denied');
  });

  it.each(['docs/a.md::$DATA', 'docs/server.key::$DATA', 'docs/a.md:hidden'])('%s: a stream of a file does not open', (path) => {
    expect(refusal(path)).toBe('file_path');
  });

  it.each(['docs/server.key.', 'docs/server.key ', '.env.'])('%j: a dot or a space at the end, which Windows drops, does not open a closed file', (path) => {
    expect(refusal(path)).not.toBe('opened');
  });
});
