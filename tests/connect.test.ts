// `npm run connect` writes into other people's projects, so it must show first, add only its own lines, take them back, and
// stop before it damages anything.
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SLOW = 40_000;
const URL_ = 'http://127.0.0.1:7771/mcp/shop';
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kanban-connect-'));
  mkdirSync(join(root, 'shop', '.git'), { recursive: true });
  mkdirSync(join(root, 'shop', '.codex'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const connect = (...args: string[]) =>
  new Promise<{ code: number; out: string }>((done) => {
    execFile(process.execPath, [resolve(__dirname, '../scripts/connect.mjs'), ...args], { env: { ...process.env, KANBAN_PROJECTS_ROOT: root, KANBAN_ARCHIVE: join(root, '.archive') } }, (e, stdout, stderr) =>
      done({ code: e ? Number(e.code) : 0, out: stdout + stderr }),
    );
  });
const path = (file: string) => join(root, 'shop', file);
const read = (file: string) => readFileSync(path(file), 'utf8');
const put = (files: Record<string, string | Buffer>) => Object.entries(files).forEach(([file, text]) => writeFileSync(path(file), text));
const FILES = ['.mcp.json', '.codex/config.toml', '.cursor/mcp.json', 'opencode.json', 'CLAUDE.md', 'AGENTS.md', '.gitignore'];
const ALL = ['shop'];

it('shows and does not write, then writes, then has nothing to do, then takes everything back letter for letter', { timeout: SLOW }, async () => {
  // Hand-made layouts: CRLF, wide indents, lists on one line, a BOM.
  const mine = {
    '.mcp.json': '{\r\n    "mcpServers": {\r\n        "other": { "command": "x", "args": ["-y", "a, }b"] }\r\n    }\r\n}\r\n',
    'opencode.json': '{"theme":"dark","list":[1, 2]}',
    '.codex/config.toml': 'model = "m"\r\n\r\n[projects.x]\r\ntrust = "yes"\r\n',
    'CLAUDE.md': '\ufeff# Rules\r\n\r\nBe kind.\r\n',
  };
  put(mine);

  expect((await connect(...ALL)).out).toContain('Nothing is written yet');
  expect(FILES.filter((f) => existsSync(path(f)))).toEqual(['.mcp.json', '.codex/config.toml', 'opencode.json', 'CLAUDE.md']);
  for (const [file, text] of Object.entries(mine)) expect(read(file)).toBe(text);

  expect((await connect(...ALL, '--write')).code).toBe(0);
  expect(JSON.parse(read('.mcp.json')).mcpServers).toEqual({ other: { command: 'x', args: ['-y', 'a, }b'] }, kanban: { type: 'http', url: URL_ } });
  expect(read('.mcp.json')).toContain('"other": { "command": "x", "args": ["-y", "a, }b"] },\r\n        "kanban"');
  expect(JSON.parse(read('.cursor/mcp.json'))).toEqual({ mcpServers: { kanban: { url: URL_ } } });
  expect(JSON.parse(read('opencode.json'))).toEqual({ theme: 'dark', list: [1, 2], mcp: { kanban: { type: 'remote', url: URL_ } } });
  expect(read('.codex/config.toml')).toBe(`${mine['.codex/config.toml']}\r\n[mcp_servers.kanban]\r\nurl = "${URL_}"\r\n`);
  expect(read('CLAUDE.md').startsWith(`${mine['CLAUDE.md']}\r\n<!-- kanban:start -->\r\n`)).toBe(true);
  expect(read('AGENTS.md').startsWith('<!-- kanban:start -->\n')).toBe(true);
  expect(read('.gitignore')).toBe('board/activity.jsonl\nboard/usage.json\n');

  expect((await connect(...ALL, '--write')).out).toContain('All done already');

  await connect(...ALL, '--remove', '--write');
  for (const [file, text] of Object.entries(mine)) expect(read(file)).toBe(text);
  expect(FILES.filter((f) => existsSync(path(f)))).toEqual(['.mcp.json', '.codex/config.toml', 'opencode.json', 'CLAUDE.md', '.gitignore']);
});

it('another port or language changes only that; what the owner added stays', { timeout: SLOW }, async () => {
  put({ 'CLAUDE.md': '# Rules\n' });
  await connect(...ALL, '--write');
  put({
    '.mcp.json': read('.mcp.json').replace('"type": "http",', '"type": "http",\n      "headers": { "Accept-Language": "ru" },'),
    'CLAUDE.md': `${read('CLAUDE.md')}\nAfter.\n`,
  });
  await connect(...ALL, '--port', '8080', '--lang', 'ru', '--write');
  expect(JSON.parse(read('.mcp.json')).mcpServers.kanban).toEqual({ type: 'http', headers: { 'Accept-Language': 'ru' }, url: URL_.replace('7771', '8080') });
  expect(read('.codex/config.toml')).toBe(`[mcp_servers.kanban]\nurl = "${URL_.replace('7771', '8080')}"\n`);
  expect(read('CLAUDE.md').match(/kanban:start/g)).toHaveLength(1);
  expect(read('CLAUDE.md')).toContain('Задачи - на доске');
  // The usual port in the command, another one in the files: they are still ours to take out.
  await connect(...ALL, '--remove', '--write');
  expect(FILES.filter((f) => existsSync(path(f)))).toEqual(['CLAUDE.md', '.gitignore']);
  expect(read('CLAUDE.md')).toBe('# Rules\n\nAfter.\n');
});

describe('one text for all agents', () => {
  it('AGENTS.md is enough; a CLAUDE.md is never created, because it would switch AGENTS.md off', { timeout: SLOW }, async () => {
    put({ 'AGENTS.md': '# Rules\n' });
    await connect('shop', '--write');
    expect([read('AGENTS.md').includes('kanban:start'), existsSync(path('CLAUDE.md'))]).toEqual([true, false]);
    expect((await connect('shop', '--local', '--write')).out).toContain('No CLAUDE.local.md');
    expect(existsSync(path('CLAUDE.local.md'))).toBe(false);
  });

  it('a CLAUDE.md that takes AGENTS.md in is left as it is', { timeout: SLOW }, async () => {
    put({ 'CLAUDE.md': '@AGENTS.md\n\nBe kind.\n' });
    await connect('shop', '--write');
    expect(read('CLAUDE.md')).toBe('@AGENTS.md\n\nBe kind.\n');
    expect(read('AGENTS.md')).toContain('kanban:start');
  });

  it('when one agent goes, the common text stays for the others; with the last one it goes too', { timeout: SLOW }, async () => {
    await connect('shop', '--for', 'claude,codex', '--write');
    await connect('shop', '--for', 'codex', '--remove', '--write');
    expect([existsSync(path('.codex/config.toml')), existsSync(path('.mcp.json')), read('AGENTS.md').includes('kanban:start')]).toEqual([false, true, true]);
    await connect('shop', '--for', 'claude', '--remove', '--write');
    expect([existsSync(path('.mcp.json')), existsSync(path('AGENTS.md'))]).toEqual([false, false]);
  });
});

describe('--remove keeps an archive', () => {
  const shelf = () => join(root, '.archive', 'shop');

  it('what was taken out and a copy of the board; the board itself stays; other secrets of a config are not copied', { timeout: SLOW }, async () => {
    put({ '.mcp.json': '{\n  "mcpServers": {\n    "other": { "command": "x", "env": { "KEY": "secret-of-another" } }\n  }\n}\n' });
    mkdirSync(path('board'));
    put({ 'board/tasks.json': '{"cards": []}\n', 'board/activity.jsonl': '{"n":1}\n' });
    await connect('shop', '--write');
    expect((await connect('shop', '--remove')).out).toContain('First a copy');
    expect(existsSync(shelf())).toBe(false);

    await connect('shop', '--remove', '--write');
    const [time, ...more] = readdirSync(shelf());
    expect(more).toEqual([]);
    const kept = (file: string) => readFileSync(join(shelf(), time, file), 'utf8');
    expect(readdirSync(join(shelf(), time)).sort()).toEqual(['about.json', 'activity.jsonl', 'files', 'tasks.json']);
    expect(JSON.parse(kept('about.json'))).toMatchObject({ project: 'shop', connector: URL_, board: ['tasks.json', 'activity.jsonl'], files_changed: ['.mcp.json'] });
    expect(readdirSync(join(shelf(), time, 'files')).sort()).toEqual(['.codex', '.cursor', 'AGENTS.md', 'opencode.json']);
    expect(kept('files/opencode.json')).toContain(URL_);
    expect([kept('tasks.json'), read('board/tasks.json')]).toEqual(['{"cards": []}\n', '{"cards": []}\n']);

    // Nothing to take out: no empty archives.
    await connect('shop', '--remove', '--write');
    expect(readdirSync(shelf())).toHaveLength(1);
  });

  it('two archives of the same second do not get in each other\'s way', { timeout: SLOW }, async () => {
    await connect('shop', '--write');
    const local = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-');
    const taken = Array.from({ length: 60 }, (_, i) => local(Date.now() + i * 1000));
    for (const name of taken) mkdirSync(join(shelf(), name), { recursive: true });
    expect((await connect('shop', '--remove', '--write')).code).toBe(0);
    const made = readdirSync(shelf()).filter((name) => !taken.includes(name));
    expect(made).toEqual([expect.stringMatching(/-2$/)]);
    expect(existsSync(join(shelf(), made[0], 'about.json'))).toBe(true);
  });

  it('no archive, no removal', { timeout: SLOW }, async () => {
    await connect('shop', '--write');
    writeFileSync(join(root, '.archive'), 'a file in its place');
    const { code, out } = await connect('shop', '--remove', '--write');
    expect([code, out.includes('Nothing is changed'), existsSync(path('.mcp.json'))]).toEqual([1, true, true]);
  });
});

describe('what it cannot change safely stops everything, and nothing is written', () => {
  it.each<[string, string, string | Buffer, string]>([
    ['comments in JSON', '.mcp.json', '{ // a comment\n}', 'is not plain JSON'],
    ['a server of another owner', '.mcp.json', '{"mcpServers": {"kanban": {"command": "mine"}}}', 'another server named kanban'],
    ['the same in TOML', '.codex/config.toml', '[mcp_servers.kanban]\nurl = "http://127.0.0.1:9/other"\n', 'already has another'],
    ['an inline table', '.codex/config.toml', '[mcp_servers]\nkanban = { url = "x" }\n', 'already mentions'],
    ['a one-byte encoding', 'CLAUDE.md', Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x0a]), 'is not a UTF-8 text'],
    ['UTF-16 from an old PowerShell', '.gitignore', Buffer.from('\ufeffnode_modules\r\n', 'utf16le'), 'is not a UTF-8 text'],
    ['half of our marks', 'CLAUDE.md', 'x\n<!-- kanban:start -->\ny\n', 'only one of the marks'],
  ])('%s', { timeout: SLOW }, async (_what, file, content, says) => {
    put({ [file]: content });
    const { code, out } = await connect('shop', '--for', 'claude,codex', '--write');
    expect(out).toContain(says);
    expect(code).toBe(1);
    expect(readFileSync(path(file))).toEqual(Buffer.from(content as string));
    expect(FILES.filter((f) => existsSync(path(f)))).toEqual([file]);
  });

  it('--remove leaves a server of another owner alone, and asks when our table has grown', { timeout: SLOW }, async () => {
    const other = '{"mcpServers": {"kanban": {"command": "mine"}}}';
    put({ '.mcp.json': other });
    expect((await connect('shop', '--remove', '--write')).code).toBe(0);
    expect(read('.mcp.json')).toBe(other);
    const grown = `[a]\nb = 1\n\n[mcp_servers.kanban]\nurl = "${URL_}"\nhttp_headers = { x = "y" }\n`;
    put({ '.codex/config.toml': grown });
    expect((await connect('shop', '--for', 'codex', '--remove', '--write')).out).toContain('Take it out by hand');
    expect(read('.codex/config.toml')).toBe(grown);
  });

  it('a file that refuses to be written: the ones before it are put back', { timeout: SLOW }, async () => {
    put({ 'CLAUDE.md': '# Rules\n' });
    mkdirSync(path('.cursor'));
    chmodSync(path('CLAUDE.md'), 0o444);
    const { code, out } = await connect('shop', '--write');
    chmodSync(path('CLAUDE.md'), 0o666);
    // Root writes into a read-only file, so there the command simply succeeds.
    if (process.getuid?.() === 0) return expect(code).toBe(0);
    expect(out).toContain('Nothing is changed');
    expect(code).toBe(1);
    expect(read('CLAUDE.md')).toBe('# Rules\n');
    expect(existsSync(path('.mcp.json'))).toBe(false);
  });

  it('a link that leads out of the project', { timeout: SLOW }, async (test) => {
    writeFileSync(join(root, 'shared.md'), 'shared\n');
    try {
      symlinkSync(join(root, 'shared.md'), path('CLAUDE.md'));
    } catch {
      return test.skip(); // Windows allows links only to some accounts
    }
    expect((await connect('shop', '--write')).out).toContain('is a link that leads out');
    expect(readFileSync(join(root, 'shared.md'), 'utf8')).toBe('shared\n');
  });
});

describe('--local: only for the one who runs it', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: join(root, 'shop'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  beforeEach(() => {
    rmSync(path('.git'), { recursive: true });
    rmSync(path('.codex'), { recursive: true });
    git('init', '-q');
    put({ 'CLAUDE.md': '# Rules\n', '.gitignore': 'node_modules\n' });
    git('add', '.');
  });
  const LOCAL = ['shop', '--local', '--for', 'claude,codex'];

  it('git sees nothing new, and --remove leaves no trace but the two logs', { timeout: SLOW }, async () => {
    const clean = git('status', '--short');
    const before = readFileSync(path('.git/info/exclude'), 'utf8');
    expect((await connect(...LOCAL, '--write')).code).toBe(0);
    mkdirSync(path('board'));
    put({ 'board/activity.jsonl': '{}\n', 'board/usage.json': '{}\n' });
    expect(git('status', '--short', '--untracked-files=all')).toBe(clean);
    expect([read('CLAUDE.md'), read('.gitignore')]).toEqual(['# Rules\n', 'node_modules\n']);
    expect(read('CLAUDE.local.md')).toContain('use the tools of `kanban` instead');
    expect(JSON.parse(read('.mcp.json')).mcpServers.kanban.url).toBe(URL_);
    expect((await connect(...LOCAL, '--write')).out).toContain('All done already');

    await connect(...LOCAL, '--remove', '--write');
    expect(['.mcp.json', 'CLAUDE.local.md', '.codex/config.toml'].filter((f) => existsSync(path(f)))).toEqual([]);
    expect(read('.git/info/exclude')).toBe(`${before}# kanban:start shop\n/board/activity.jsonl\n/board/usage.json\n# kanban:end shop\n`);
  });

  const at = (project: string, ...args: string[]) =>
    new Promise<string>((done) => {
      execFile(process.execPath, [resolve(__dirname, '../scripts/connect.mjs'), project, ...args], { env: { ...process.env, KANBAN_PROJECTS_ROOT: join(root, 'shop'), KANBAN_ARCHIVE: join(root, '.archive') } }, (_e, stdout, stderr) => done(stdout + stderr));
    });
  const status = () => git('status', '--short', '--untracked-files=all');

  it('projects of one repository whose names begin alike do not touch each other', { timeout: SLOW }, async () => {
    const clean = status();
    for (const name of ['a-2', 'a', 'my [app]']) mkdirSync(path(name));
    for (const name of ['a-2', 'a', 'my [app]']) await at(name, '--local', '--write');
    expect(status()).toBe(clean);
    expect(await at('a-2', '--local', '--write')).toContain('All done already');
    await at('a', '--remove', '--write');
    expect([existsSync(path('a/.mcp.json')), existsSync(path('a-2/.mcp.json')), status()]).toEqual([false, true, clean]);
  });

  it('--remove finds the private connection by itself; connecting for everyone replaces it', { timeout: SLOW }, async () => {
    const clean = status();
    await connect('shop', '--local', '--write');
    await connect('shop', '--write');
    expect([existsSync(path('CLAUDE.local.md')), read('CLAUDE.md').includes('kanban:start')]).toEqual([false, true]);
    git('add', '.mcp.json'); // git takes it again
    git('reset', '-q', '--', '.mcp.json');
    await connect('shop', '--remove', '--write');
    await connect('shop', '--local', '--write');
    await connect('shop', '--remove', '--write');
    expect(['.mcp.json', 'CLAUDE.local.md'].filter((f) => existsSync(path(f)))).toEqual([]);
    expect(read('CLAUDE.md')).toBe('# Rules\n');
    expect(status().replace(/^.M? *\.gitignore$/m, '').trim()).toBe(clean.replace(/^.*\.gitignore$/m, '').trim());
  });

  it('it says what git still sees, what it stops offering, and that git does not work', { timeout: SLOW }, async () => {
    put({ '.gitignore': '!*.json\n', '.mcp.json': '{"mcpServers": {"mine": {"command": "x"}}}\n' });
    const { out } = await connect('shop', '--local', '--write');
    expect(out).toContain('Yours, not in git yet: .mcp.json');
    expect(out).toContain('git still sees .mcp.json');
    rmSync(path('.git'), { recursive: true });
    mkdirSync(path('.git'));
    const broken = await connect('shop', '--local', '--write');
    expect([broken.code, broken.out.includes('git does not work in this folder')]).toEqual([1, true]);
  });

  it('connecting or leaving agents one by one does not uncover the files of the others', { timeout: SLOW }, async () => {
    const clean = status();
    await connect('shop', '--local', '--for', 'claude', '--write');
    await connect('shop', '--local', '--for', 'codex', '--write');
    expect(status()).toBe(clean);
    await connect('shop', '--local', '--for', 'codex', '--remove', '--write');
    expect([existsSync(path('.codex/config.toml')), existsSync(path('.mcp.json')), status()]).toEqual([false, true, clean]);
  });

  it('a private file deleted by hand leaves no line behind', { timeout: SLOW }, async () => {
    await connect('shop', '--local', '--write');
    rmSync(path('CLAUDE.local.md'));
    await connect('shop', '--remove', '--write');
    expect(read('.git/info/exclude')).not.toMatch(/CLAUDE|mcp|codex|cursor|opencode/);
  });

  it('a shared config of one agent does not stop the others, unless it was asked for by name', { timeout: SLOW }, async () => {
    put({ 'opencode.json': '{}\n' });
    git('add', 'opencode.json');
    const { code, out } = await connect('shop', '--local', '--write');
    expect([code, out.includes('opencode is skipped'), existsSync(path('.mcp.json')), read('opencode.json')]).toEqual([0, true, true, '{}\n']);
    expect((await connect('shop', '--local', '--for', 'opencode', '--write')).code).toBe(1);
    expect(out).not.toContain('claude mcp add');
  });

  it('Claude Code left out this way gets its own command, in the language of the page that sends the person here', { timeout: SLOW }, async () => {
    put({ '.mcp.json': '{}\n' });
    git('add', '.mcp.json');
    const said = async (...more: string[]) => (await connect('shop', '--local', ...more)).out.split('\n').filter((line) => line.includes('claude'));
    expect(await said()).toEqual([
      '.mcp.json is in git, so a change to it would not stay with you: claude is skipped.',
      'To connect Claude Code for you alone, run this in the folder of the project: claude mcp add --transport http kanban http://127.0.0.1:7771/mcp/shop',
    ]);
    expect((await said('--lang', 'ru'))[1]).toBe('Чтобы подключить Claude Code только для себя, выполните в папке проекта: claude mcp add --transport http kanban http://127.0.0.1:7771/mcp/shop');
  });

  it('a git that the project has brought is not started, whatever PATH says', { timeout: SLOW }, async () => {
    const windows = process.platform === 'win32';
    const name = windows ? 'git.exe' : 'git';
    const real = (process.env.PATH ?? '').split(delimiter).filter((x) => isAbsolute(x) && !x.includes('node_modules') && existsSync(join(x, name)));
    expect(real).not.toEqual([]);
    const brought = ['.', 'tools', 'node_modules/.bin'];
    for (const folder of brought) {
      mkdirSync(path(folder), { recursive: true });
      // On Windows it is node under this name, which understands nothing of git; elsewhere it says that it has run.
      if (windows) copyFileSync(process.execPath, path(join(folder, name)));
      else writeFileSync(path(join(folder, name)), `#!/bin/sh\necho ran >> "${join(root, 'RAN')}"\nexit 1\n`, { mode: 0o755 });
    }
    for (const first of ['.', '', 'tools', path('node_modules/.bin'), ...(windows ? ['"."'] : [])]) {
      const PATH = [first, ...real.map((x) => (windows ? `"${x}"` : x))].join(delimiter);
      const { code, out } = await new Promise<{ code: number; out: string }>((done) => {
        const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|NoDefaultCurrentDirectoryInExePath)$/i.test(k)));
        execFile(process.execPath, [resolve(__dirname, '../scripts/connect.mjs'), ...LOCAL], { cwd: path('.'), env: { ...env, PATH, KANBAN_PROJECTS_ROOT: root, KANBAN_ARCHIVE: join(root, '.archive') } }, (e, stdout, stderr) => done({ code: e ? Number(e.code) : 0, out: stdout + stderr }));
      });
      expect([first, code, out.includes('git does not work')]).toEqual([first, 0, false]);
    }
    expect(existsSync(join(root, 'RAN'))).toBe(false);
  });

  it('a config that git tracks is left alone', { timeout: SLOW }, async () => {
    put({ '.mcp.json': '{}\n' });
    git('add', '.mcp.json');
    const { code, out } = await connect(...LOCAL, '--write');
    expect([code, out.includes('.mcp.json: is in git')]).toEqual([1, true]);
    expect([read('.mcp.json'), existsSync(path('CLAUDE.local.md'))]).toEqual(['{}\n', false]);
  });

  it('a project in a folder of a larger repository', { timeout: SLOW }, async () => {
    mkdirSync(join(root, 'shop', 'inner', 'board'), { recursive: true });
    const run = (...args: string[]) =>
      new Promise<void>((done) => {
        execFile(process.execPath, [resolve(__dirname, '../scripts/connect.mjs'), ...args], { env: { ...process.env, KANBAN_PROJECTS_ROOT: join(root, 'shop'), KANBAN_ARCHIVE: join(root, '.archive') } }, () => done());
      });
    await run('inner', '--local', '--write');
    put({ 'inner/board/activity.jsonl': '{}\n' });
    expect(existsSync(path('inner/.mcp.json'))).toBe(true);
    expect(git('status', '--short', '--untracked-files=all')).not.toContain('inner');
  });
});

it.each([['..'], ['../shop'], ['nope'], []])('a project is a folder of the root, by name: %s', { timeout: SLOW }, async (...name) => {
  expect((await connect(...name, '--write')).code).toBe(1);
});
